import type { Line, Train } from "../api/types.ts";
import { estimateProgress, stationIdForStop } from "../trains/positionEstimate.ts";

// The line sheet's strip: one row per station the line serves, top to bottom in the
// southbound order /api/lines sends. The longest run of stations sits in lane 0. Each
// branch gets its own lane beside it, joined to the row where it splits off or merges in,
// so a fork reads as prongs that can end early.

export type StripRow = { stationId: string; lane: number };

// One piece of track between two rows. The rows can be far apart when a branch's rows
// sit between them; the track then runs straight past those rows.
export type StripEdge = { fromRow: number; toRow: number; fromLane: number; toLane: number };

export type StripLayout = { rows: StripRow[]; edges: StripEdge[]; laneCount: number };

export type Graph = { stationIds: string[]; next: Map<string, string[]>; previous: Map<string, string[]> };

function edgeKey(fromId: string, toId: string): string {
  return `${fromId}>${toId}`;
}

function collectEdges(line: Line): { stationIds: string[]; edges: Set<string> } {
  const stationIds: string[] = [];
  const seen = new Set<string>();
  const edges = new Set<string>();
  for (const path of line.paths) {
    for (let index = 0; index < path.length; index += 1) {
      const stationId = path[index];
      if (!seen.has(stationId)) {
        seen.add(stationId);
        stationIds.push(stationId);
      }
      // The same stop twice in a row is not a piece of track.
      if (index > 0 && path[index - 1] !== stationId) {
        edges.add(edgeKey(path[index - 1], stationId));
      }
    }
  }
  return { stationIds, edges };
}

function reachableWithout(fromId: string, toId: string, edges: Set<string>, next: Map<string, string[]>): boolean {
  const skipped = edgeKey(fromId, toId);
  const visited = new Set<string>();
  const toVisit = [fromId];
  while (toVisit.length > 0) {
    const current = toVisit.pop()!;
    for (const neighbor of next.get(current) ?? []) {
      const key = edgeKey(current, neighbor);
      if (key === skipped || !edges.has(key) || visited.has(neighbor)) {
        continue;
      }
      if (neighbor === toId) {
        return true;
      }
      visited.add(neighbor);
      toVisit.push(neighbor);
    }
  }
  return false;
}

// Builds the track graph. An express run that skips stops also appears as a local run in
// another path, so its edge is dropped when the stations it joins are linked another way.
export function trackGraph(line: Line): Graph {
  const { stationIds, edges } = collectEdges(line);
  const allNext = new Map<string, string[]>();
  for (const key of edges) {
    const [fromId, toId] = key.split(">");
    const list = allNext.get(fromId) ?? [];
    list.push(toId);
    allNext.set(fromId, list);
  }

  const next = new Map<string, string[]>();
  const previous = new Map<string, string[]>();
  for (const stationId of stationIds) {
    next.set(stationId, []);
    previous.set(stationId, []);
  }
  for (const key of edges) {
    const [fromId, toId] = key.split(">");
    if (reachableWithout(fromId, toId, edges, allNext)) {
      continue;
    }
    next.get(fromId)!.push(toId);
    previous.get(toId)!.push(fromId);
  }
  return { stationIds, next, previous };
}

// Stations ordered so every station comes after all the ones before it on any path.
function topologicalOrder(graph: Graph): string[] {
  const remainingBefore = new Map<string, number>();
  const ready: string[] = [];
  for (const stationId of graph.stationIds) {
    const count = graph.previous.get(stationId)!.length;
    remainingBefore.set(stationId, count);
    if (count === 0) {
      ready.push(stationId);
    }
  }
  const order: string[] = [];
  while (ready.length > 0) {
    const stationId = ready.shift()!;
    order.push(stationId);
    for (const neighbor of graph.next.get(stationId)!) {
      const count = remainingBefore.get(neighbor)! - 1;
      remainingBefore.set(neighbor, count);
      if (count === 0) {
        ready.push(neighbor);
      }
    }
  }
  return order;
}

// The run with the most stations: the strip's straight lane 0.
export function longestRun(graph: Graph): string[] {
  const order = topologicalOrder(graph);
  const lengthTo = new Map<string, number>();
  const cameFrom = new Map<string, string>();
  let lastStation: string | null = null;
  for (const stationId of order) {
    let best = 1;
    for (const previousId of graph.previous.get(stationId)!) {
      const candidate = lengthTo.get(previousId)! + 1;
      if (candidate > best) {
        best = candidate;
        cameFrom.set(stationId, previousId);
      }
    }
    lengthTo.set(stationId, best);
    if (lastStation === null || best > lengthTo.get(lastStation)!) {
      lastStation = stationId;
    }
  }

  const run: string[] = [];
  let current: string | undefined = lastStation ?? undefined;
  while (current !== undefined) {
    run.unshift(current);
    current = cameFrom.get(current);
  }
  return run;
}

// Splits the stations off the main run into branches: runs of stations joined one to one.
export function branches(graph: Graph, mainRun: Set<string>): string[][] {
  const result: string[][] = [];
  const branchOf = new Map<string, string[]>();
  for (const stationId of topologicalOrder(graph)) {
    if (mainRun.has(stationId)) {
      continue;
    }
    const before = graph.previous.get(stationId)!;
    let branch: string[] | undefined;
    if (before.length === 1 && graph.next.get(before[0])!.length === 1) {
      branch = branchOf.get(before[0]);
    }
    if (branch === undefined) {
      branch = [];
      result.push(branch);
    }
    branch.push(stationId);
    branchOf.set(stationId, branch);
  }
  return result;
}

// Puts each branch's rows right after the row it splits from, or right before the row it
// merges into, so prongs stay short. A branch hanging off another branch waits its turn.
function placeBranches(mainRun: string[], branchList: string[][], graph: Graph): string[] {
  const order = [...mainRun];
  let waiting = branchList;
  while (waiting.length > 0) {
    const stillWaiting: string[][] = [];
    for (const branch of waiting) {
      const first = branch[0];
      const last = branch[branch.length - 1];
      let splitRow = -1;
      for (const previousId of graph.previous.get(first)!) {
        splitRow = Math.max(splitRow, order.indexOf(previousId));
      }
      if (splitRow >= 0) {
        order.splice(splitRow + 1, 0, ...branch);
        continue;
      }
      let mergeRow = -1;
      for (const nextId of graph.next.get(last)!) {
        const row = order.indexOf(nextId);
        if (row >= 0 && (mergeRow === -1 || row < mergeRow)) {
          mergeRow = row;
        }
      }
      if (mergeRow >= 0) {
        order.splice(mergeRow, 0, ...branch);
        continue;
      }
      stillWaiting.push(branch);
    }
    // A branch joined to nothing placed (data the graph can't link) goes at the end.
    if (stillWaiting.length === waiting.length) {
      for (const branch of stillWaiting) {
        order.push(...branch);
      }
      break;
    }
    waiting = stillWaiting;
  }
  return order;
}

export type IndexSpan = { first: number; last: number };

// The positions a branch's lane is busy over, including the track that joins it to its neighbors.
export function branchSpan(branch: string[], indexOf: Map<string, number>, graph: Graph): IndexSpan {
  let first = Infinity;
  let last = -Infinity;
  const touched = [...branch, ...graph.previous.get(branch[0])!, ...graph.next.get(branch[branch.length - 1])!];
  for (const stationId of touched) {
    const index = indexOf.get(stationId)!;
    first = Math.min(first, index);
    last = Math.max(last, index);
  }
  return { first, last };
}

type BranchSpan = { branch: string[]; span: IndexSpan };

// Gives each branch the lowest lane not already busy over its rows. Lane 0 is the main run.
function assignLanes(branchList: string[][], rowOf: Map<string, number>, graph: Graph): Map<string, number> {
  const spans: BranchSpan[] = [];
  for (const branch of branchList) {
    spans.push({ branch, span: branchSpan(branch, rowOf, graph) });
  }
  spans.sort((a, b) => a.span.first - b.span.first);

  const laneOf = new Map<string, number>();
  const laneBusyUntil: number[] = [Infinity];
  for (const { branch, span } of spans) {
    let lane = 1;
    while (lane < laneBusyUntil.length && laneBusyUntil[lane] >= span.first) {
      lane += 1;
    }
    laneBusyUntil[lane] = span.last;
    for (const stationId of branch) {
      laneOf.set(stationId, lane);
    }
  }
  return laneOf;
}

export function stripLayout(line: Line): StripLayout {
  const graph = trackGraph(line);
  const mainRun = longestRun(graph);
  const branchList = branches(graph, new Set(mainRun));
  const order = placeBranches(mainRun, branchList, graph);

  const rowOf = new Map<string, number>();
  for (let row = 0; row < order.length; row += 1) {
    rowOf.set(order[row], row);
  }
  const laneOf = assignLanes(branchList, rowOf, graph);

  let laneCount = 1;
  const rows: StripRow[] = [];
  for (const stationId of order) {
    const lane = laneOf.get(stationId) ?? 0;
    laneCount = Math.max(laneCount, lane + 1);
    rows.push({ stationId, lane });
  }

  const edges: StripEdge[] = [];
  for (const fromId of order) {
    for (const toId of graph.next.get(fromId)!) {
      const fromRow = rowOf.get(fromId)!;
      const toRow = rowOf.get(toId)!;
      edges.push({ fromRow, toRow, fromLane: rows[fromRow].lane, toLane: rows[toRow].lane });
    }
  }
  return { rows, edges, laneCount };
}

// Where a train sits on the strip. Row and lane can be fractional: a moving train sits
// between two rows at its estimated progress. Northbound trains use the left track and
// point up, toward the first row; southbound trains use the right track and point down.
export type StripTrainSpot = { row: number; lane: number; side: "left" | "right" };

export function stripRowsByStation(layout: StripLayout): Map<string, number> {
  const rowOf = new Map<string, number>();
  for (let row = 0; row < layout.rows.length; row += 1) {
    rowOf.set(layout.rows[row].stationId, row);
  }
  return rowOf;
}

// The lane a piece of track is in at a given row. It matches the drawn track: a track that
// changes lanes bends within one row of its main-side end and runs straight otherwise.
export function laneAtRow(rowA: number, laneA: number, rowB: number, laneB: number, row: number): number {
  let topRow = rowA;
  let topLane = laneA;
  let bottomRow = rowB;
  let bottomLane = laneB;
  if (rowB < rowA) {
    topRow = rowB;
    topLane = laneB;
    bottomRow = rowA;
    bottomLane = laneA;
  }
  if (topLane === bottomLane) {
    return topLane;
  }
  let bendStart = bottomRow - 1;
  if (bottomLane > topLane) {
    bendStart = topRow;
  }
  const amount = Math.min(1, Math.max(0, row - bendStart));
  return topLane + (bottomLane - topLane) * amount;
}

export function stripTrainSpot(train: Train, layout: StripLayout, rowOf: Map<string, number>, nowMs: number): StripTrainSpot | null {
  let side: StripTrainSpot["side"] = "right";
  if (train.direction === "NORTH") {
    side = "left";
  }
  const estimate = estimateProgress(train, nowMs);
  if (estimate.kind === "between") {
    const fromRow = rowOf.get(estimate.fromStationId);
    const toRow = rowOf.get(estimate.toStationId);
    if (fromRow !== undefined && toRow !== undefined) {
      const fromLane = layout.rows[fromRow].lane;
      const toLane = layout.rows[toRow].lane;
      const row = fromRow + (toRow - fromRow) * estimate.progress;
      const lane = laneAtRow(fromRow, fromLane, toRow, toLane, row);
      return { row, lane, side };
    }
  }
  const row = rowOf.get(stationIdForStop(train.stopId));
  if (row === undefined) {
    return null;
  }
  return { row, lane: layout.rows[row].lane, side };
}
