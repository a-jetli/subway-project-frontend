import type { Arrival, Direction, TimeSource } from "../api/types.ts";

export const MAX_ARRIVALS_PER_GROUP = 2;
const PAST_GRACE_MS = 60_000;

export type ArrivalGroup = {
  key: string;
  routeId: string;
  platformSign: string;
  firstTimeMs: number;
  arrivals: Arrival[];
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

function recordSource(shown: ShownTimeSources, source: TimeSource): void {
  if (source === "LIVE") {
    shown.live = true;
  } else if (source === "SCHEDULED") {
    shown.scheduled = true;
  } else if (source === "UNASSIGNED") {
    shown.unassigned = true;
  }
}

export function groupArrivals(arrivals: Arrival[], nowMs: number): GroupedArrivals {
  const cutoffMs = nowMs - PAST_GRACE_MS;
  const buckets = new Map<string, { routeId: string; platformSign: string; items: Arrival[] }>();

  for (const arrival of arrivals) {
    const arrivalMs = Date.parse(arrival.time);
    if (!Number.isFinite(arrivalMs) || arrivalMs < cutoffMs) {
      continue;
    }
    const platformSign = platformSignLabel(
      arrival.directionLabel,
      arrival.headsign,
      arrival.direction,
    );
    const key = `${arrival.routeId}::${platformSign}`;

    let bucket = buckets.get(key);
    if (bucket === undefined) {
      bucket = { routeId: arrival.routeId, platformSign, items: [] };
      buckets.set(key, bucket);
    }
    bucket.items.push(arrival);
  }

  const groups: ArrivalGroup[] = [];
  for (const [key, bucket] of buckets.entries()) {
    bucket.items.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
    const trimmedItems = bucket.items.slice(0, MAX_ARRIVALS_PER_GROUP);
    if (trimmedItems.length === 0) {
      continue;
    }
    const firstTimeMs = Date.parse(trimmedItems[0].time);
    groups.push({
      key,
      routeId: bucket.routeId,
      platformSign: bucket.platformSign,
      firstTimeMs,
      arrivals: trimmedItems,
    });
  }

  groups.sort((a, b) => {
    if (a.firstTimeMs !== b.firstTimeMs) {
      return a.firstTimeMs - b.firstTimeMs;
    }
    const routeOrder = a.routeId.localeCompare(b.routeId);
    if (routeOrder !== 0) {
      return routeOrder;
    }
    return a.platformSign.localeCompare(b.platformSign);
  });

  const shownSources: ShownTimeSources = {
    live: false,
    scheduled: false,
    unassigned: false,
  };
  for (const group of groups) {
    for (const arrival of group.arrivals) {
      recordSource(shownSources, arrival.source);
    }
  }

  return { groups, shownSources };
}
