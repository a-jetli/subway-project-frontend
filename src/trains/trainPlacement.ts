import type { ColorFamily } from "../map/families.ts";
import { trackKey } from "../map/families.ts";
import type { LanePathSegment, RouteLanes } from "../map/lanes.ts";
import { laneSideOffset } from "../map/subwayGeometry.ts";
import { TRACK_BUNDLES, bundledSegment } from "../map/trackBundles.ts";
import type { TrackBundle } from "../map/trackBundles.ts";
import { offsetPolyline, pointAlong, trackPoints } from "../map/trackCurves.ts";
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

export function pointOnLane(
  estimate: PositionEstimate,
  routeId: string,
  lookup: LaneLookup,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): TrainSpot | null {
  if (estimate.kind !== "between") {
    const station = positions.get(estimate.stationId);
    if (station === undefined) {
      return null;
    }
    return { point: station, direction: null };
  }
  const path = lanePath(estimate.fromStationId, estimate.toStationId, routeId, lookup, positions, curves, gap, bundles);
  if (path === null) {
    return null;
  }
  return pointAlong(path, estimate.progress);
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
  const track = trackPoints(fromStationId, toStationId, curves, positions);
  if (track === null) {
    return null;
  }
  const segment = lookup.get(routeId)?.get(trackKey(fromStationId, toStationId));
  // An express run drawn along its local stops has no segment of its own; the train
  // then rides the center of its own track between its two stops, slightly off the drawn lane.
  let offset = 0;
  if (segment !== undefined) {
    offset = laneSideOffset(segment, track, gap);
  }
  return offsetPolyline(track, offset);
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

function unitVector(from: Point, to: Point): Point | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) {
    return null;
  }
  return { x: dx / length, y: dy / length };
}

// Which way a train at a station is facing: toward its next stop, or else away from
// the stop it came from. Null when the feed names neither.
export function headingAtStation(train: Train, positions: ReadonlyMap<string, Point>): Point | null {
  const station = positions.get(stationIdForStop(train.stopId));
  if (station === undefined) {
    return null;
  }
  if (train.nextStop !== null) {
    const next = positions.get(stationIdForStop(train.nextStop.stopId));
    if (next !== undefined) {
      const heading = unitVector(station, next);
      if (heading !== null) {
        return heading;
      }
    }
  }
  if (train.previousStop !== null) {
    const previous = positions.get(stationIdForStop(train.previousStop.stopId));
    if (previous !== undefined) {
      return unitVector(previous, station);
    }
  }
  return null;
}

// A train at a station sits just past it in the direction it faces, so the station dot
// stays visible under it (design.md, Trains).
export function spotPastStation(station: Point, heading: Point | null, distance: number): TrainSpot {
  if (heading === null) {
    return { point: station, direction: null };
  }
  return {
    point: { x: station.x + heading.x * distance, y: station.y + heading.y * distance },
    direction: heading,
  };
}
