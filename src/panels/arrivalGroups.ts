import type { Arrival, Direction, Line, TimeSource } from "../api/types.ts";
import { stationIdForStop } from "../trains/positionEstimate.ts";

export const MAX_ARRIVALS_PER_GROUP = 2;

export type GroupedArrival = {
  arrival: Arrival;
  earlyEndName: string | null;
};

export type ArrivalGroup = {
  key: string;
  routeId: string;
  platformSign: string;
  branchEndName: string | null;
  showBranchEnd: boolean;
  firstTimeMs: number;
  arrivals: GroupedArrival[];
};

export type ShownTimeSources = {
  live: boolean;
  scheduled: boolean;
  unassigned: boolean;
};

export type GroupedArrivals = {
  groups: ArrivalGroup[];
  shownSources: ShownTimeSources;
};

export type DirectedRoutePaths = {
  south: string[][];
  north: string[][];
};

export type PreparedArrivalItem = {
  arrival: Arrival;
  branchEndName: string | null;
  earlyEndName: string | null;
  timeMs: number;
  departureMs: number;
};

export type PreparedArrivalBucket = {
  key: string;
  routeId: string;
  platformSign: string;
  items: PreparedArrivalItem[];
};

type ResolvedBranch = {
  branchKey: string;
  branchEndName: string | null;
  earlyEndName: string | null;
};

export function platformSignLabel(
  directionLabel: string | null,
  headsign: string,
  direction: Direction,
): string {
  if (directionLabel !== null) {
    const trimmedLabel = directionLabel.trim();
    if (trimmedLabel.length > 0) {
      return trimmedLabel;
    }
  }
  const trimmedHeadsign = headsign.trim();
  if (trimmedHeadsign.length > 0) {
    return `toward ${trimmedHeadsign}`;
  }
  if (direction === "NORTH") {
    return "Northbound";
  }
  return "Southbound";
}

export function buildPathsByRouteId(lines: Line[]): Map<string, DirectedRoutePaths> {
  const pathsByRouteId = new Map<string, DirectedRoutePaths>();
  for (const line of lines) {
    const northPaths: string[][] = [];
    for (const southboundPath of line.paths) {
      northPaths.push([...southboundPath].reverse());
    }
    pathsByRouteId.set(line.routeId, {
      south: line.paths,
      north: northPaths,
    });
  }
  return pathsByRouteId;
}

function directedPathsFor(
  routePaths: DirectedRoutePaths | undefined,
  direction: Direction,
): string[][] {
  if (routePaths === undefined) {
    return [];
  }
  if (direction === "NORTH") {
    return routePaths.north;
  }
  return routePaths.south;
}

function stationDisplayName(
  stationId: string,
  stationNames: Map<string, string>,
  fallbackHeadsign: string,
): string {
  const name = stationNames.get(stationId);
  if (name !== undefined) {
    const trimmedName = name.trim();
    if (trimmedName.length > 0) {
      return trimmedName;
    }
  }
  const trimmedHeadsign = fallbackHeadsign.trim();
  if (trimmedHeadsign.length > 0) {
    return trimmedHeadsign;
  }
  return stationId;
}

function resolveBranch(
  arrival: Arrival,
  routePaths: DirectedRoutePaths | undefined,
  stationNames: Map<string, string>,
): ResolvedBranch {
  if (arrival.lastStationId === null) {
    const trimmedHeadsign = arrival.headsign.trim();
    let branchEndName: string | null = null;
    if (trimmedHeadsign.length > 0) {
      branchEndName = trimmedHeadsign;
    }
    return {
      branchKey: `headsign:${trimmedHeadsign}`,
      branchEndName,
      earlyEndName: null,
    };
  }

  const currentStationId = stationIdForStop(arrival.platformId);
  const lastStationId = arrival.lastStationId;
  // Ends of the paths that pass this station, then the train's last stop, and keep going.
  // A short turn can have its own path in /api/lines (its stop pattern differs), so a path
  // ending at the last stop doesn't make it a branch; a path running past it makes it an early end.
  const endsPastLastStop = new Set<string>();
  const paths = directedPathsFor(routePaths, arrival.direction);

  for (const path of paths) {
    const startIndex = path.indexOf(currentStationId);
    if (startIndex < 0) {
      continue;
    }
    const endIndex = path.indexOf(lastStationId);
    if (endIndex <= startIndex) {
      continue;
    }
    const pathEndId = path[path.length - 1];
    if (pathEndId !== lastStationId) {
      endsPastLastStop.add(pathEndId);
    }
  }

  if (endsPastLastStop.size === 0) {
    return {
      branchKey: `id:${lastStationId}`,
      branchEndName: stationDisplayName(lastStationId, stationNames, arrival.headsign),
      earlyEndName: null,
    };
  }

  if (endsPastLastStop.size === 1) {
    const [branchEndId] = endsPastLastStop;
    return {
      branchKey: `id:${branchEndId}`,
      branchEndName: stationDisplayName(branchEndId, stationNames, arrival.headsign),
      earlyEndName: stationDisplayName(lastStationId, stationNames, arrival.headsign),
    };
  }

  return {
    branchKey: `id:${lastStationId}`,
    branchEndName: stationDisplayName(lastStationId, stationNames, arrival.headsign),
    earlyEndName: null,
  };
}

function recordSource(shown: ShownTimeSources, source: TimeSource): void {
  if (source === "LIVE") {
    shown.live = true;
  } else if (source === "SCHEDULED") {
    shown.scheduled = true;
  } else if (source === "UNASSIGNED") {
    shown.unassigned = true;
  }
}

function hasEarlyEnding(items: GroupedArrival[]): boolean {
  for (const item of items) {
    if (item.earlyEndName !== null) {
      return true;
    }
  }
  return false;
}

// Resolves branches, parses timestamps, and sorts each bucket once per arrival load so the
// 1-second clock only filters out trains whose departureTime has passed.
export function prepareArrivalGroups(
  arrivals: Arrival[],
  pathsByRouteId: Map<string, DirectedRoutePaths>,
  stationNames: Map<string, string> = new Map(),
): PreparedArrivalBucket[] {
  const buckets = new Map<string, PreparedArrivalBucket>();

  for (const arrival of arrivals) {
    const timeMs = Date.parse(arrival.time);
    const departureMs = Date.parse(arrival.departureTime);
    if (!Number.isFinite(timeMs) || !Number.isFinite(departureMs)) {
      continue;
    }
    const platformSign = platformSignLabel(
      arrival.directionLabel,
      arrival.headsign,
      arrival.direction,
    );
    const routePaths = pathsByRouteId.get(arrival.routeId);
    const branch = resolveBranch(arrival, routePaths, stationNames);
    const key = `${arrival.routeId}::${platformSign}::${branch.branchKey}`;

    let bucket = buckets.get(key);
    if (bucket === undefined) {
      bucket = {
        key,
        routeId: arrival.routeId,
        platformSign,
        items: [],
      };
      buckets.set(key, bucket);
    }
    bucket.items.push({
      arrival,
      branchEndName: branch.branchEndName,
      earlyEndName: branch.earlyEndName,
      timeMs,
      departureMs,
    });
  }

  const prepared: PreparedArrivalBucket[] = [];
  for (const bucket of buckets.values()) {
    bucket.items.sort((a, b) => a.timeMs - b.timeMs);
    prepared.push(bucket);
  }
  return prepared;
}

export function selectArrivalGroups(
  preparedBuckets: PreparedArrivalBucket[],
  nowMs: number,
): GroupedArrivals {
  const rowCountByRouteAndSign = new Map<string, number>();
  const groups: ArrivalGroup[] = [];

  for (const bucket of preparedBuckets) {
    const trimmedItems: GroupedArrival[] = [];
    let firstTimeMs = 0;
    let branchEndName: string | null = null;

    for (const item of bucket.items) {
      // A train standing at the platform can still be boarded, so it stays until it leaves.
      if (item.departureMs < nowMs) {
        continue;
      }
      if (trimmedItems.length === 0) {
        firstTimeMs = item.timeMs;
        branchEndName = item.branchEndName;
      }
      trimmedItems.push({ arrival: item.arrival, earlyEndName: item.earlyEndName });
      if (trimmedItems.length === MAX_ARRIVALS_PER_GROUP) {
        break;
      }
    }

    if (trimmedItems.length === 0) {
      continue;
    }
    const routeAndSignKey = `${bucket.routeId}::${bucket.platformSign}`;
    const existingCount = rowCountByRouteAndSign.get(routeAndSignKey) ?? 0;
    rowCountByRouteAndSign.set(routeAndSignKey, existingCount + 1);

    groups.push({
      key: bucket.key,
      routeId: bucket.routeId,
      platformSign: bucket.platformSign,
      branchEndName,
      showBranchEnd: false,
      firstTimeMs,
      arrivals: trimmedItems,
    });
  }

  for (const group of groups) {
    const routeAndSignKey = `${group.routeId}::${group.platformSign}`;
    const splitsIntoMultipleRows = (rowCountByRouteAndSign.get(routeAndSignKey) ?? 0) >= 2;
    const holdsEarlyEnding = hasEarlyEnding(group.arrivals);
    group.showBranchEnd = group.branchEndName !== null && (splitsIntoMultipleRows || holdsEarlyEnding);
  }

  groups.sort((a, b) => {
    if (a.firstTimeMs !== b.firstTimeMs) {
      return a.firstTimeMs - b.firstTimeMs;
    }
    const routeOrder = a.routeId.localeCompare(b.routeId);
    if (routeOrder !== 0) {
      return routeOrder;
    }
    const signOrder = a.platformSign.localeCompare(b.platformSign);
    if (signOrder !== 0) {
      return signOrder;
    }
    return a.key.localeCompare(b.key);
  });

  const shownSources: ShownTimeSources = {
    live: false,
    scheduled: false,
    unassigned: false,
  };
  for (const group of groups) {
    for (const item of group.arrivals) {
      recordSource(shownSources, item.arrival.source);
    }
  }

  return { groups, shownSources };
}

export function groupArrivals(
  arrivals: Arrival[],
  nowMs: number,
  lines: Line[] = [],
  stationNames: Map<string, string> = new Map(),
): GroupedArrivals {
  const pathsByRouteId = buildPathsByRouteId(lines);
  const prepared = prepareArrivalGroups(arrivals, pathsByRouteId, stationNames);
  return selectArrivalGroups(prepared, nowMs);
}
