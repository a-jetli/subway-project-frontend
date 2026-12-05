import type { Direction, Line } from "../api/types.ts";
import type { PositionEstimate } from "../trains/positionEstimate.ts";
import { branches, longestRun, trackGraph } from "./lineStrip.ts";
import type { Graph } from "./lineStrip.ts";

// The stop slider's rail as a small track map (owner's sketch, 2026-12-04): the line runs
// left to right, and where it forks, each branch runs beside it as a prong above or below,
// ending where the branch ends. Column is the position along the line; lane 0 is the
// longest run of stations, -1 the first prong above, 1 the first below, and so on.

export type SliderStop = { stationId: string; column: number; lane: number };
export type SliderTrack = { fromStationId: string; toStationId: string };

export type SliderLayout = {
  stops: SliderStop[];
  tracks: SliderTrack[];
  columnCount: number;
  minLane: number;
  maxLane: number;
  // Lane 0's stations, first to last, for the terminal names under the rail.
  mainRun: string[];
};

// A branch takes the columns right after the stop it splits from, or right before the
// stop it merges into, so it runs beside the main line. A branch hanging off another
// branch waits until that one has columns.
function branchColumns(mainRun: string[], branchList: string[][], graph: Graph): Map<string, number> {
  const columnOf = new Map<string, number>();
  for (let index = 0; index < mainRun.length; index += 1) {
    columnOf.set(mainRun[index], index);
  }
  let waiting = branchList;
  while (waiting.length > 0) {
    const stillWaiting: string[][] = [];
    for (const branch of waiting) {
      const startColumn = branchStartColumn(branch, columnOf, graph);
      if (startColumn === null) {
        stillWaiting.push(branch);
        continue;
      }
      for (let index = 0; index < branch.length; index += 1) {
        columnOf.set(branch[index], startColumn + index);
      }
    }
    // A branch joined to nothing placed (data the graph can't link) goes after the end.
    if (stillWaiting.length === waiting.length) {
      for (const branch of stillWaiting) {
        const startColumn = mainRun.length;
        for (let index = 0; index < branch.length; index += 1) {
          columnOf.set(branch[index], startColumn + index);
        }
      }
      break;
    }
    waiting = stillWaiting;
  }
  return columnOf;
}

function branchStartColumn(branch: string[], columnOf: Map<string, number>, graph: Graph): number | null {
  let splitColumn: number | null = null;
  for (const previousId of graph.previous.get(branch[0])!) {
    const column = columnOf.get(previousId);
    if (column !== undefined && (splitColumn === null || column > splitColumn)) {
      splitColumn = column;
    }
  }
  if (splitColumn !== null) {
    return splitColumn + 1;
  }
  let mergeColumn: number | null = null;
  for (const nextId of graph.next.get(branch[branch.length - 1])!) {
    const column = columnOf.get(nextId);
    if (column !== undefined && (mergeColumn === null || column < mergeColumn)) {
      mergeColumn = column;
    }
  }
  if (mergeColumn !== null) {
    return mergeColumn - branch.length;
  }
  return null;
}

type ColumnSpan = { first: number; last: number };

// The columns a prong's lane is busy over, including the track joining it to its neighbors.
function branchSpan(branch: string[], columnOf: Map<string, number>, graph: Graph): ColumnSpan {
  let first = Infinity;
  let last = -Infinity;
  const touched = [...branch, ...graph.previous.get(branch[0])!, ...graph.next.get(branch[branch.length - 1])!];
  for (const stationId of touched) {
    const column = columnOf.get(stationId)!;
    first = Math.min(first, column);
    last = Math.max(last, column);
  }
  return { first, last };
}

function overlaps(span: ColumnSpan, taken: ColumnSpan[]): boolean {
  for (const other of taken) {
    if (span.first <= other.last && other.first <= span.last) {
      return true;
    }
  }
  return false;
}

type BranchSpan = { branch: string[]; span: ColumnSpan };

// Prongs alternate above and below the main line from left to right, moving further out
// only when a nearer lane is already busy over the same columns.
function branchLanes(branchList: string[][], columnOf: Map<string, number>, graph: Graph): Map<string, number> {
  const ordered: BranchSpan[] = [];
  for (const branch of branchList) {
    ordered.push({ branch, span: branchSpan(branch, columnOf, graph) });
  }
  ordered.sort((a, b) => a.span.first - b.span.first);

  const laneOf = new Map<string, number>();
  const takenByLane = new Map<number, ColumnSpan[]>();
  for (let index = 0; index < ordered.length; index += 1) {
    const { branch, span } = ordered[index];
    let side = -1;
    if (index % 2 === 1) {
      side = 1;
    }
    let lane = 0;
    for (let distance = 1; lane === 0; distance += 1) {
      for (const candidate of [side * distance, -side * distance]) {
        const taken = takenByLane.get(candidate) ?? [];
        if (lane === 0 && !overlaps(span, taken)) {
          lane = candidate;
          taken.push(span);
          takenByLane.set(candidate, taken);
        }
      }
    }
    for (const stationId of branch) {
      laneOf.set(stationId, lane);
    }
  }
  return laneOf;
}

export function sliderLayout(line: Line): SliderLayout {
  const graph = trackGraph(line);
  const mainRun = longestRun(graph);
  const branchList = branches(graph, new Set(mainRun));
  const columnOf = branchColumns(mainRun, branchList, graph);
  const laneOf = branchLanes(branchList, columnOf, graph);

  // A merging branch longer than the main line before it would start left of column 0.
  let firstColumn = 0;
  for (const column of columnOf.values()) {
    firstColumn = Math.min(firstColumn, column);
  }

  const stops: SliderStop[] = [];
  let columnCount = 0;
  let minLane = 0;
  let maxLane = 0;
  for (const stationId of graph.stationIds) {
    const column = columnOf.get(stationId)! - firstColumn;
    const lane = laneOf.get(stationId) ?? 0;
    stops.push({ stationId, column, lane });
    columnCount = Math.max(columnCount, column + 1);
    minLane = Math.min(minLane, lane);
    maxLane = Math.max(maxLane, lane);
  }

  const tracks: SliderTrack[] = [];
  for (const fromStationId of graph.stationIds) {
    for (const toStationId of graph.next.get(fromStationId)!) {
      tracks.push({ fromStationId, toStationId });
    }
  }
  return { stops, tracks, columnCount, minLane, maxLane, mainRun };
}

export function findStop(layout: SliderLayout, stationId: string): SliderStop | null {
  for (const stop of layout.stops) {
    if (stop.stationId === stationId) {
      return stop;
    }
  }
  return null;
}

// The stop the arrow keys move to along the track: forward follows the line toward its
// last stop, back toward its first. At a fork, stay in the same lane when possible.
export function neighborStop(layout: SliderLayout, stationId: string, forward: boolean): SliderStop | null {
  const current = findStop(layout, stationId);
  if (current === null) {
    return null;
  }
  let chosen: SliderStop | null = null;
  for (const track of layout.tracks) {
    let neighborId: string | null = null;
    if (forward && track.fromStationId === stationId) {
      neighborId = track.toStationId;
    } else if (!forward && track.toStationId === stationId) {
      neighborId = track.fromStationId;
    }
    if (neighborId === null) {
      continue;
    }
    const neighbor = findStop(layout, neighborId);
    if (neighbor === null) {
      continue;
    }
    if (chosen === null || (neighbor.lane === current.lane && chosen.lane !== current.lane)) {
      chosen = neighbor;
    }
  }
  return chosen;
}

// The route the slider moves along: one way through the line, terminal to terminal,
// passing the given stop. From a stop on a prong it follows that prong; elsewhere it
// keeps to the main line at every fork. Ordered left to right.
export function routeThrough(layout: SliderLayout, stationId: string): SliderStop[] {
  const start = findStop(layout, stationId);
  if (start === null) {
    return [];
  }
  const before: SliderStop[] = [];
  let previous = neighborStop(layout, start.stationId, false);
  while (previous !== null) {
    before.unshift(previous);
    previous = neighborStop(layout, previous.stationId, false);
  }
  const after: SliderStop[] = [];
  let next = neighborStop(layout, start.stationId, true);
  while (next !== null) {
    after.push(next);
    next = neighborStop(layout, next.stationId, true);
  }
  return [...before, start, ...after];
}

// The stop on a route closest to a column, for snapping while dragging.
export function nearestOnRoute(route: SliderStop[], column: number): SliderStop | null {
  let nearest: SliderStop | null = null;
  for (const stop of route) {
    if (nearest === null || Math.abs(stop.column - column) < Math.abs(nearest.column - column)) {
      nearest = stop;
    }
  }
  return nearest;
}

// The stop closest to a point on the rail, in rail units: one unit per column across,
// laneHeight units per lane down. Used for taps.
export function nearestStop(layout: SliderLayout, column: number, lane: number, laneHeight: number): SliderStop | null {
  let nearest: SliderStop | null = null;
  let nearestDistance = Infinity;
  for (const stop of layout.stops) {
    const across = stop.column - column;
    const down = (stop.lane - lane) * laneHeight;
    const distance = Math.hypot(across, down);
    if (distance < nearestDistance) {
      nearest = stop;
      nearestDistance = distance;
    }
  }
  return nearest;
}

// How far, in stops, the up and down keys reach sideways to find a prong.
const LANE_HOP_REACH = 3;

// For the up and down keys: the stop in the given lane closest to a column, or null when
// that lane has no stop nearby, so a key never jumps far along the line.
export function stopInLane(layout: SliderLayout, column: number, lane: number): SliderStop | null {
  let closest: SliderStop | null = null;
  for (const stop of layout.stops) {
    const distance = Math.abs(stop.column - column);
    if (stop.lane !== lane || distance > LANE_HOP_REACH) {
      continue;
    }
    if (closest === null || distance < Math.abs(closest.column - column)) {
      closest = stop;
    }
  }
  return closest;
}

// Where a train sits on the slider: a column (fractional while it runs between stops), the lane
// it is in there, and which side of the rail it rides. Northbound trains ride on the "before"
// side, heading toward column 0, matching the line strip's left track.
export type SliderTrainSpot = { column: number; lane: number; side: "before" | "after"; moving: boolean };

export function sliderTrainSpot(layout: SliderLayout, estimate: PositionEstimate, direction: Direction): SliderTrainSpot | null {
  let side: SliderTrainSpot["side"] = "after";
  if (direction === "NORTH") {
    side = "before";
  }
  if (estimate.kind === "between") {
    const from = findStop(layout, estimate.fromStationId);
    const to = findStop(layout, estimate.toStationId);
    if (from !== null && to !== null) {
      const column = from.column + (to.column - from.column) * estimate.progress;
      return { column, lane: laneAtColumn(from, to, column), side, moving: true };
    }
  }
  const stop = findStop(layout, stationIdOf(estimate));
  if (stop === null) {
    return null;
  }
  return { column: stop.column, lane: stop.lane, side, moving: false };
}

function stationIdOf(estimate: PositionEstimate): string {
  if (estimate.kind === "between") {
    return estimate.toStationId;
  }
  return estimate.stationId;
}

// Matches the drawn track: a track that changes lanes bends within one column of its
// main-line end and runs straight otherwise.
function laneAtColumn(first: SliderStop, second: SliderStop, column: number): number {
  let left = first;
  let right = second;
  if (second.column < first.column) {
    left = second;
    right = first;
  }
  if (left.lane === right.lane) {
    return left.lane;
  }
  const bend = Math.min(1, right.column - left.column);
  const leavingMainLine = Math.abs(right.lane) > Math.abs(left.lane);
  if (leavingMainLine) {
    const intoBend = column - left.column;
    if (intoBend >= bend) {
      return right.lane;
    }
    return left.lane + (right.lane - left.lane) * (intoBend / bend);
  }
  const beforeEnd = right.column - column;
  if (beforeEnd >= bend) {
    return left.lane;
  }
  return right.lane - (right.lane - left.lane) * (beforeEnd / bend);
}
