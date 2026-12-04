import type { Complex, Line, Route, Train } from "../api/types.ts";

export type LineRowSummary = {
  routeId: string;
  shortName: string;
  endpoints: string;
  statusText: string;
  runningCount: number;
};

export type CollapsedLineItem = {
  routeId: string;
  coveredRouteIds: string[];
};

// Express variants (6X, 7X, FX) fold into their parent letter on the compact phone strip.
export function collapseExpressRows(rows: LineRowSummary[]): CollapsedLineItem[] {
  const presentIds = new Set<string>();
  for (const row of rows) {
    presentIds.add(row.routeId.toUpperCase());
  }

  const expressByParent = new Map<string, string[]>();
  for (const row of rows) {
    const normalized = row.routeId.toUpperCase();
    const isExpress = normalized.length === 2 && normalized.endsWith("X");
    const parentId = normalized.slice(0, 1);
    if (isExpress && presentIds.has(parentId)) {
      const list = expressByParent.get(parentId) ?? [];
      list.push(row.routeId);
      expressByParent.set(parentId, list);
    }
  }

  const collapsed: CollapsedLineItem[] = [];
  for (const row of rows) {
    const normalized = row.routeId.toUpperCase();
    const isExpress = normalized.length === 2 && normalized.endsWith("X");
    const parentId = normalized.slice(0, 1);
    if (isExpress && presentIds.has(parentId)) {
      continue;
    }
    const extraRoutes = expressByParent.get(normalized) ?? [];
    collapsed.push({
      routeId: row.routeId,
      coveredRouteIds: [row.routeId, ...extraRoutes],
    });
  }
  return collapsed;
}

export function isCollapsedLineFocused(
  item: CollapsedLineItem,
  focusedRouteId: string | null,
): boolean {
  if (focusedRouteId === null) {
    return false;
  }
  for (const routeId of item.coveredRouteIds) {
    if (routeId === focusedRouteId) {
      return true;
    }
  }
  return false;
}

export function buildStationNameMap(complexes: Complex[]): Map<string, string> {
  const stationNames = new Map<string, string>();
  for (const complex of complexes) {
    for (const station of complex.stations) {
      stationNames.set(station.stationId, station.name);
    }
  }
  return stationNames;
}

export function findLongestPath(paths: string[][]): string[] | null {
  let longest: string[] | null = null;
  for (const path of paths) {
    if (longest === null || path.length > longest.length) {
      longest = path;
    }
  }
  return longest;
}

export function lineEndpointsLabel(
  route: Route,
  line: Line | undefined,
  stationNames: Map<string, string>,
): string {
  if (line !== undefined) {
    const longestPath = findLongestPath(line.paths);
    if (longestPath !== null && longestPath.length >= 2) {
      const firstId = longestPath[0];
      const lastId = longestPath[longestPath.length - 1];
      const firstName = stationNames.get(firstId);
      const lastName = stationNames.get(lastId);
      if (firstName !== undefined && lastName !== undefined) {
        return `${firstName} to ${lastName}`;
      }
    }
  }

  if (route.longName.trim().length > 0) {
    return route.longName.trim();
  }
  return `Line ${route.shortName}`;
}

export function countAssignedTrainsByRoute(trains: Train[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const train of trains) {
    if (!train.assigned) {
      continue;
    }
    const previous = counts.get(train.routeId) ?? 0;
    counts.set(train.routeId, previous + 1);
  }
  return counts;
}

export function formatRunningTrains(count: number, trainsLoaded: boolean): string {
  if (!trainsLoaded) {
    return "Checking live trains...";
  }
  if (count === 0) {
    return "No trains running now";
  }
  if (count === 1) {
    return "1 train running";
  }
  return `${count} trains running`;
}

export function buildLineRows(
  routes: Route[],
  lines: Line[],
  complexes: Complex[],
  trains: Train[],
  trainsLoaded: boolean,
): LineRowSummary[] {
  const stationNames = buildStationNameMap(complexes);
  const linesByRouteId = new Map<string, Line>();
  for (const line of lines) {
    linesByRouteId.set(line.routeId, line);
  }
  const trainCounts = countAssignedTrainsByRoute(trains);

  const rows: LineRowSummary[] = [];
  for (const route of routes) {
    const line = linesByRouteId.get(route.routeId);
    const endpoints = lineEndpointsLabel(route, line, stationNames);
    const runningCount = trainCounts.get(route.routeId) ?? 0;
    const statusText = formatRunningTrains(runningCount, trainsLoaded);
    rows.push({
      routeId: route.routeId,
      shortName: route.shortName,
      endpoints,
      statusText,
      runningCount,
    });
  }
  return rows;
}
