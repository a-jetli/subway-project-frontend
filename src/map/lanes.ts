import type { Line } from "../api/types.ts";
import type { Point } from "./webMercator.ts";

export type Lane = {
  routeId: string;
  laneIndex: number;
};

export type LaneSegment = {
  // These endpoints follow the stretch direction, not the input path direction.
  stationIds: [string, string];
  stretchId: number;
  normal: Point;
  // Ascending lane indices. Offset a point by laneIndex * gap * normal.
  lanes: Lane[];
};

export type LanePathSegment = {
  fromStationId: string;
  toStationId: string;
  stretchId: number;
  laneIndex: number;
  // Keep this normal even when a path traverses the segment backward.
  normal: Point;
};

export type RouteLanes = {
  routeId: string;
  // Continuous drawing paths, split when an earlier path already drew a segment.
  paths: LanePathSegment[][];
};

export type LaneLayout = {
  segments: LaneSegment[];
  routes: RouteLanes[];
};

type TrackSegment = {
  key: string;
  stationIds: [string, string];
  routeIds: Set<string>;
};

type Stretch = {
  stationIds: string[];
  segments: TrackSegment[];
};

type Connections = Map<string, TrackSegment[]>;

type TrackNetwork = {
  segments: Map<string, TrackSegment>;
  continuations: Set<string>;
};

function segmentKey(firstStationId: string, secondStationId: string): string {
  const stationIds = [firstStationId, secondStationId].sort();
  return JSON.stringify(stationIds);
}

function continuationKey(firstKey: string, secondKey: string): string {
  return JSON.stringify([firstKey, secondKey].sort());
}

function collectSegments(lines: Line[]): TrackNetwork {
  const segments = new Map<string, TrackSegment>();
  const continuations = new Set<string>();
  for (const line of lines) {
    for (const path of line.paths) {
      let previousKey: string | null = null;
      for (let index = 1; index < path.length; index += 1) {
        const firstStationId = path[index - 1];
        const secondStationId = path[index];
        if (firstStationId === secondStationId) continue;
        const key = segmentKey(firstStationId, secondStationId);
        if (previousKey !== null && previousKey !== key) {
          continuations.add(continuationKey(previousKey, key));
        }
        previousKey = key;
        let segment = segments.get(key);
        if (!segment) {
          segment = { key, stationIds: [firstStationId, secondStationId], routeIds: new Set() };
          segments.set(key, segment);
        }
        segment.routeIds.add(line.routeId);
      }
    }
  }
  return { segments, continuations };
}

function connectSegments(segments: TrackSegment[]): Connections {
  const connections: Connections = new Map();
  for (const segment of segments) {
    for (const stationId of segment.stationIds) {
      const neighbors = connections.get(stationId) ?? [];
      neighbors.push(segment);
      connections.set(stationId, neighbors);
    }
  }
  return connections;
}

function otherStation(segment: TrackSegment, stationId: string): string {
  if (segment.stationIds[0] === stationId) return segment.stationIds[1];
  return segment.stationIds[0];
}

function continuesStretch(neighbors: TrackSegment[], continuations: Set<string>): boolean {
  if (neighbors.length !== 2) return false;
  const key = continuationKey(neighbors[0].key, neighbors[1].key);
  return continuations.has(key);
}

function walkStretch(
  startStationId: string,
  firstSegment: TrackSegment,
  connections: Connections,
  continuations: Set<string>,
  visited: Set<string>,
): Stretch {
  const stretch: Stretch = { stationIds: [startStationId], segments: [] };
  let stationId = startStationId;
  let segment = firstSegment;
  while (!visited.has(segment.key)) {
    visited.add(segment.key);
    stretch.segments.push(segment);
    stationId = otherStation(segment, stationId);
    stretch.stationIds.push(stationId);
    const neighbors = connections.get(stationId)!;
    if (!continuesStretch(neighbors, continuations)) break;
    const nextSegment = neighbors.find((neighbor) => neighbor.key !== segment.key)!;
    segment = nextSegment;
  }
  return stretch;
}

function groupStretches(segments: TrackSegment[], continuations: Set<string>): Stretch[] {
  const groups = new Map<string, TrackSegment[]>();
  for (const segment of segments) {
    const routeIds = [...segment.routeIds].sort();
    const key = JSON.stringify(routeIds);
    const group = groups.get(key) ?? [];
    group.push(segment);
    groups.set(key, group);
  }
  const stretches: Stretch[] = [];
  for (const key of [...groups.keys()].sort()) {
    const connections = connectSegments(groups.get(key)!);
    const stationIds = [...connections.keys()].sort();
    const visited = new Set<string>();
    for (const stationId of stationIds) {
      const neighbors = connections.get(stationId)!;
      if (continuesStretch(neighbors, continuations)) continue;
      for (const segment of neighbors) {
        if (visited.has(segment.key)) continue;
        stretches.push(walkStretch(stationId, segment, connections, continuations, visited));
      }
    }
    // A closed loop has no endpoint. Start at its smallest station ID instead.
    for (const stationId of stationIds) {
      for (const segment of connections.get(stationId)!) {
        if (visited.has(segment.key)) continue;
        stretches.push(walkStretch(stationId, segment, connections, continuations, visited));
      }
    }
  }
  return stretches;
}

function position(stationId: string, positions: ReadonlyMap<string, Point>): Point {
  const point = positions.get(stationId);
  if (!point) throw new Error(`Missing map position for station ${stationId}`);
  return point;
}

function unitDirection(from: Point, to: Point): Point {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const length = Math.hypot(x, y);
  if (length === 0) return { x: 0, y: 0 };
  return { x: x / length, y: y / length };
}

function segmentNormal(fromId: string, toId: string, positions: ReadonlyMap<string, Point>): Point {
  const direction = unitDirection(position(fromId, positions), position(toId, positions));
  if (direction.x === 0 && direction.y === 0) {
    throw new Error(`Stations ${fromId} and ${toId} have the same map position`);
  }
  return { x: -direction.y, y: direction.x };
}

function stretchNormal(stretch: Stretch, positions: ReadonlyMap<string, Point>): Point {
  const firstStationId = stretch.stationIds[0];
  const lastStationId = stretch.stationIds[stretch.stationIds.length - 1];
  const direction = unitDirection(position(firstStationId, positions), position(lastStationId, positions));
  if (direction.x === 0 && direction.y === 0) {
    return segmentNormal(firstStationId, stretch.stationIds[1], positions);
  }
  return { x: -direction.y, y: direction.x };
}

function endScore(
  routeId: string,
  stationId: string,
  insideSegments: Set<string>,
  connections: Connections,
  normal: Point,
  positions: ReadonlyMap<string, Point>,
): number {
  let score = 0;
  let outsideStops = 0;
  const origin = position(stationId, positions);
  for (const segment of connections.get(stationId)!) {
    if (insideSegments.has(segment.key) || !segment.routeIds.has(routeId)) continue;
    const outsideStationId = otherStation(segment, stationId);
    const direction = unitDirection(origin, position(outsideStationId, positions));
    score += normal.x * direction.x + normal.y * direction.y;
    outsideStops += 1;
  }
  if (outsideStops === 0) return 0;
  // Express/local variants and branches supply several exits, but each end counts once.
  return score / outsideStops;
}

function orderLanes(
  stretch: Stretch,
  connections: Connections,
  positions: ReadonlyMap<string, Point>,
): Lane[] {
  const normal = stretchNormal(stretch, positions);
  const insideSegments = new Set(stretch.segments.map((segment) => segment.key));
  const firstStationId = stretch.stationIds[0];
  const lastStationId = stretch.stationIds[stretch.stationIds.length - 1];
  const scores = [];
  for (const routeId of stretch.segments[0].routeIds) {
    const firstScore = endScore(routeId, firstStationId, insideSegments, connections, normal, positions);
    const lastScore = endScore(routeId, lastStationId, insideSegments, connections, normal, positions);
    scores.push({ routeId, score: firstScore + lastScore });
  }
  scores.sort((first, second) => {
    if (first.score !== second.score) return first.score - second.score;
    if (first.routeId < second.routeId) return -1;
    if (first.routeId > second.routeId) return 1;
    return 0;
  });
  const lanes: Lane[] = [];
  for (let index = 0; index < scores.length; index += 1) {
    lanes.push({ routeId: scores[index].routeId, laneIndex: index - (scores.length - 1) / 2 });
  }
  return lanes;
}

function routePaths(line: Line, segments: Map<string, LaneSegment>): RouteLanes {
  const paths: LanePathSegment[][] = [];
  const visited = new Set<string>();
  for (const stationIds of line.paths) {
    let path: LanePathSegment[] = [];
    for (let index = 1; index < stationIds.length; index += 1) {
      const fromStationId = stationIds[index - 1];
      const toStationId = stationIds[index];
      if (fromStationId === toStationId) continue;
      const key = segmentKey(fromStationId, toStationId);
      if (visited.has(key)) {
        if (path.length > 0) paths.push(path);
        path = [];
        continue;
      }
      visited.add(key);
      const segment = segments.get(key)!;
      const lane = segment.lanes.find((lane) => lane.routeId === line.routeId)!;
      path.push({ fromStationId, toStationId, stretchId: segment.stretchId, laneIndex: lane.laneIndex, normal: segment.normal });
    }
    if (path.length > 0) paths.push(path);
  }
  return { routeId: line.routeId, paths };
}

/**
 * Assign lanes before applying zoom-dependent spacing. A stretch ends at a branch
 * or a change of route set; joined segments must be consecutive in an input path.
 * It runs from the smaller endpoint ID to the larger;
 * loops start at the smallest station ID and take the smaller segment key first.
 * Normals rotate that traversal by 90 degrees: (-dy, dx). Segment normals follow
 * bends without reversing for individual routes. Scoring uses the end-to-end
 * stretch normal, or its first segment normal when the endpoints coincide.
 * The renderer joins different stretches at station centers, under station dots.
 */
export function assignLanes(lines: Line[], positions: ReadonlyMap<string, Point>): LaneLayout {
  const tracks = collectSegments(lines);
  const orderedTracks: TrackSegment[] = [];
  for (const key of [...tracks.segments.keys()].sort()) orderedTracks.push(tracks.segments.get(key)!);
  const connections = connectSegments(orderedTracks);
  const stretches = groupStretches(orderedTracks, tracks.continuations);
  const segments = new Map<string, LaneSegment>();
  for (let stretchId = 0; stretchId < stretches.length; stretchId += 1) {
    const stretch = stretches[stretchId];
    const lanes = orderLanes(stretch, connections, positions);
    for (let index = 0; index < stretch.segments.length; index += 1) {
      const fromId = stretch.stationIds[index];
      const toId = stretch.stationIds[index + 1];
      const normal = segmentNormal(fromId, toId, positions);
      segments.set(stretch.segments[index].key, { stationIds: [fromId, toId], stretchId, normal, lanes });
    }
  }
  const orderedSegments: LaneSegment[] = [];
  for (const segment of orderedTracks) orderedSegments.push(segments.get(segment.key)!);
  const orderedLines = [...lines].sort((first, second) => {
    if (first.routeId < second.routeId) return -1;
    if (first.routeId > second.routeId) return 1;
    return 0;
  });
  const routes = orderedLines.map((line) => routePaths(line, segments));
  return { segments: orderedSegments, routes };
}
