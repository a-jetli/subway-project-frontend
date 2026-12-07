import type { ColorFamily } from "../map/families.ts";
import { trackKey } from "../map/families.ts";
import type { LanePathSegment, RouteLanes } from "../map/lanes.ts";
import { laneSideOffset } from "../map/subwayGeometry.ts";
import { TRACK_BUNDLES, bundledSegment } from "../map/trackBundles.ts";
import type { TrackBundle } from "../map/trackBundles.ts";
import { offsetPolyline, pointAlong, pointAtDistance, trackPoints, withoutRepeats } from "../map/trackCurves.ts";
import type { TrackCurves } from "../map/trackCurves.ts";
import type { Point } from "../map/webMercator.ts";
import type { Train } from "../api/types.ts";
import { stationIdForStop, stepMarker } from "./positionEstimate.ts";
import type { MarkerState, PositionEstimate } from "./positionEstimate.ts";

// One color family's drawn lanes, as SubwayLayer builds them.
export type FamilyLanes = { family: ColorFamily; route: RouteLanes };

// For each route, its family's lane segments keyed by track (an unordered station pair).
export type LaneLookup = Map<string, Map<string, LanePathSegment>>;

export type TrainSpot = {
  point: Point;
  // Unit vector the train travels along, or null when it sits at a station.
  direction: Point | null;
};

// The eased marker for one train: which piece of track it's on and how far along.
export type TrainMarker = { key: string; state: MarkerState };

export function laneLookup(familyLanes: FamilyLanes[]): LaneLookup {
  const lookup: LaneLookup = new Map();
  for (const { family, route } of familyLanes) {
    const segmentsByTrack = new Map<string, LanePathSegment>();
    for (const path of route.paths) {
      for (const segment of path) {
        segmentsByTrack.set(trackKey(segment.fromStationId, segment.toStationId), segment);
      }
    }
    for (const routeId of family.routeSegments.keys()) {
      lookup.set(routeId, segmentsByTrack);
    }
  }
  return lookup;
}

// Longest express jump we will stitch through intermediate local stops.
const MAX_STITCH_HOPS = 15;
const STITCH_EPSILON = 0.000001;

function buildNeighbors(segments: ReadonlyMap<string, LanePathSegment>): Map<string, string[]> {
  const neighbors = new Map<string, string[]>();
  for (const segment of segments.values()) {
    const first = segment.fromStationId;
    const second = segment.toStationId;
    const fromFirst = neighbors.get(first) ?? [];
    fromFirst.push(second);
    neighbors.set(first, fromFirst);
    const fromSecond = neighbors.get(second) ?? [];
    fromSecond.push(first);
    neighbors.set(second, fromSecond);
  }
  return neighbors;
}

// Finds the shortest chain of drawn local stops between two stations in the same family,
// so an express train follows the drawn local lanes instead of cutting straight across.
function findStationChain(
  fromStationId: string,
  toStationId: string,
  segments: ReadonlyMap<string, LanePathSegment>,
): string[] | null {
  if (fromStationId === toStationId) {
    return null;
  }
  const neighbors = buildNeighbors(segments);
  if (!neighbors.has(fromStationId) || !neighbors.has(toStationId)) {
    return null;
  }
  const parent = new Map<string, string | null>([[fromStationId, null]]);
  const depth = new Map<string, number>([[fromStationId, 0]]);
  const queue: string[] = [fromStationId];
  let head = 0;

  while (head < queue.length) {
    const current = queue[head];
    head += 1;
    if (current === toStationId) {
      break;
    }
    const currentDepth = depth.get(current)!;
    if (currentDepth >= MAX_STITCH_HOPS) {
      continue;
    }
    for (const next of neighbors.get(current) ?? []) {
      if (parent.has(next)) {
        continue;
      }
      parent.set(next, current);
      depth.set(next, currentDepth + 1);
      queue.push(next);
    }
  }

  if (!parent.has(toStationId)) {
    return null;
  }
  const chain: string[] = [];
  let step: string | null = toStationId;
  while (step !== null) {
    chain.push(step);
    step = parent.get(step) ?? null;
  }
  chain.reverse();
  return chain;
}

function singleHopLanePath(
  fromStationId: string,
  toStationId: string,
  routeId: string,
  segments: ReadonlyMap<string, LanePathSegment> | undefined,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  bundles: readonly TrackBundle[],
): Point[] | null {
  const bundled = bundledSegment(fromStationId, toStationId, routeId, positions, curves, gap, bundles);
  if (bundled !== null) {
    return bundled.points;
  }
  const track = trackPoints(fromStationId, toStationId, curves, positions);
  if (track === null) {
    return null;
  }
  const segment = segments?.get(trackKey(fromStationId, toStationId));
  let offset = 0;
  if (segment !== undefined) {
    offset = laneSideOffset(segment, track, gap);
  }
  return offsetPolyline(track, offset);
}

// The lane a route's train rides between two stations, from the first toward the second.
// It only changes with zoom, so TrainLayer keeps the result instead of rebuilding it every tick.
export function lanePath(
  fromStationId: string,
  toStationId: string,
  routeId: string,
  lookup: LaneLookup,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): Point[] | null {
  const bundled = bundledSegment(fromStationId, toStationId, routeId, positions, curves, gap, bundles);
  if (bundled !== null) {
    return bundled.points;
  }
  const segments = lookup.get(routeId);
  const hasDirectSegment = segments?.has(trackKey(fromStationId, toStationId)) ?? false;
  if (hasDirectSegment || segments === undefined) {
    return singleHopLanePath(fromStationId, toStationId, routeId, segments, positions, curves, gap, bundles);
  }

  // An express run drawn along its local stops has no direct segment in the family's lanes.
  // Stitch those local lane hops so the train follows the drawn curve and lane offset.
  const chain = findStationChain(fromStationId, toStationId, segments);
  if (chain !== null) {
    const stitched: Point[] = [];
    let allFound = true;
    for (let index = 1; index < chain.length; index += 1) {
      const hop = singleHopLanePath(chain[index - 1], chain[index], routeId, segments, positions, curves, gap, bundles);
      if (hop === null) {
        allFound = false;
        break;
      }
      for (const point of hop) {
        stitched.push(point);
      }
    }
    if (allFound && stitched.length >= 2) {
      return withoutRepeats(stitched, STITCH_EPSILON);
    }
  }

  return singleHopLanePath(fromStationId, toStationId, routeId, segments, positions, curves, gap, bundles);
}

function markerKey(estimate: PositionEstimate): string {
  if (estimate.kind === "between") {
    return `${estimate.fromStationId}>${estimate.toStationId}`;
  }
  return `at ${estimate.stationId}`;
}

// Eases a train's marker toward its latest estimate without ever moving it backward
// (positionEstimate.stepMarker). Distance here is progress along the current piece of
// track; when the train reaches a new piece, the marker starts fresh on it.
export function advanceMarker(previous: TrainMarker | undefined, estimate: PositionEstimate, elapsedMs: number): TrainMarker {
  const key = markerKey(estimate);
  let progress = 0;
  if (estimate.kind === "between") {
    progress = estimate.progress;
  }
  const stopped = estimate.kind !== "between";
  if (previous === undefined || previous.key !== key) {
    return { key, state: { distance: progress } };
  }
  return { key, state: stepMarker(previous.state, { distance: progress, stopped }, elapsedMs) };
}

export function easedEstimate(estimate: PositionEstimate, marker: TrainMarker): PositionEstimate {
  if (estimate.kind !== "between") {
    return estimate;
  }
  return { ...estimate, progress: marker.state.distance };
}

// A train at a station sits just past it in the direction it faces, so the station dot
// stays visible under it (design.md, Trains).
export function spotPastStation(station: Point, heading: Point, distance: number): TrainSpot {
  return {
    point: { x: station.x + heading.x * distance, y: station.y + heading.y * distance },
    direction: heading,
  };
}

// Places a train standing at a station just past the dot along its drawn lane
// (toward its next stop, or else past the end of the lane it arrived on).
// With neither stop on the map it sits on the station dot.
export function spotAtStation(
  train: Train,
  stationId: string,
  positions: ReadonlyMap<string, Point>,
  distance: number,
  getLanePath: (fromStationId: string, toStationId: string) => Point[] | null,
): TrainSpot | null {
  const station = positions.get(stationId);
  if (station === undefined) {
    return null;
  }

  if (train.nextStop !== null) {
    const nextStationId = stationIdForStop(train.nextStop.stopId);
    if (nextStationId !== stationId) {
      const outgoing = getLanePath(stationId, nextStationId);
      if (outgoing !== null) {
        const spot = pointAtDistance(outgoing, distance);
        if (spot.direction !== null) {
          return spot;
        }
      }
    }
  }

  if (train.previousStop !== null) {
    const previousStationId = stationIdForStop(train.previousStop.stopId);
    if (previousStationId !== stationId) {
      const incoming = getLanePath(previousStationId, stationId);
      if (incoming !== null) {
        const end = pointAlong(incoming, 1);
        if (end.direction !== null) {
          return spotPastStation(end.point, end.direction, distance);
        }
      }
    }
  }

  return { point: station, direction: null };
}
