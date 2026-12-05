import type { LanePathSegment, RouteLanes } from "./lanes.ts";
import { trackKey } from "./families.ts";
import { TRACK_BUNDLES, bundledSegment } from "./trackBundles.ts";
import type { TrackBundle } from "./trackBundles.ts";
import { distanceToPolyline, offsetPolyline, trackPoints } from "./trackCurves.ts";
import type { TrackCurves } from "./trackCurves.ts";
import type { Point } from "./webMercator.ts";

export type LineGeometry = { points: Point[] };
export const MITER_LIMIT = 2;
// One station-to-station piece of a lane: its track shifted sideways, plus the station it starts at.
type OffsetSegment = { points: Point[]; center: Point; startOffset: number; endOffset: number };

// The lane's side comes from the stretch normal, so every route keeps its side through bends
// even when its path runs the segment backward.
export function laneSideOffset(segment: LanePathSegment, track: Point[], gap: number): number {
  const from = track[0];
  const to = track[track.length - 1];
  const chordNormal = { x: -(to.y - from.y), y: to.x - from.x };
  const alignment = chordNormal.x * segment.normal.x + chordNormal.y * segment.normal.y;
  let offset = segment.laneIndex * gap;
  if (alignment < 0) {
    offset = -offset;
  }
  return offset;
}

function offsetSegment(
  segment: LanePathSegment,
  routeId: string,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  bundles: readonly TrackBundle[],
): OffsetSegment {
  const bundled = bundledSegment(segment.fromStationId, segment.toStationId, routeId, positions, curves, gap, bundles);
  if (bundled !== null) {
    return {
      points: bundled.points,
      center: positions.get(segment.fromStationId)!,
      startOffset: bundled.startOffset,
      endOffset: bundled.endOffset,
    };
  }
  const track = trackPoints(segment.fromStationId, segment.toStationId, curves, positions)!;
  const offset = laneSideOffset(segment, track, gap);
  return { points: offsetPolyline(track, offset), center: track[0], startOffset: offset, endOffset: offset };
}

function cross(first: Point, second: Point): number {
  return first.x * second.y - first.y * second.x;
}

// Where the last edge of one lane piece meets the first edge of the next, capped near the station.
function joinPoint(before: OffsetSegment, after: OffsetSegment): Point {
  const beforeFrom = before.points[before.points.length - 2];
  const beforeTo = before.points[before.points.length - 1];
  const afterFrom = after.points[0];
  const afterTo = after.points[1];
  const firstDirection = { x: beforeTo.x - beforeFrom.x, y: beforeTo.y - beforeFrom.y };
  const secondDirection = { x: afterTo.x - afterFrom.x, y: afterTo.y - afterFrom.y };
  const denominator = cross(firstDirection, secondDirection);
  if (Math.abs(denominator) < 0.000001) {
    return beforeTo;
  }
  const between = { x: afterFrom.x - beforeFrom.x, y: afterFrom.y - beforeFrom.y };
  const amount = cross(between, secondDirection) / denominator;
  const intersection = {
    x: beforeFrom.x + firstDirection.x * amount,
    y: beforeFrom.y + firstDirection.y * amount,
  };
  const x = intersection.x - after.center.x;
  const y = intersection.y - after.center.y;
  const distance = Math.hypot(x, y);
  const limit = Math.abs(after.startOffset) * MITER_LIMIT;
  if (distance > limit && distance > 0) {
    return { x: after.center.x + x * limit / distance, y: after.center.y + y * limit / distance };
  }
  return intersection;
}

function pushInnerPoints(points: Point[], segment: OffsetSegment): void {
  for (let index = 1; index < segment.points.length - 1; index += 1) {
    points.push(segment.points[index]);
  }
}

function buildRun(
  segments: LanePathSegment[],
  routeId: string,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  bundles: readonly TrackBundle[],
): LineGeometry {
  const points: Point[] = [];
  let previous: OffsetSegment | null = null;
  for (const segment of segments) {
    const current = offsetSegment(segment, routeId, positions, curves, gap, bundles);
    if (previous === null) {
      points.push(current.points[0]);
    } else if (Math.abs(previous.endOffset - current.startOffset) < 0.000001) {
      if (Math.abs(current.startOffset) < 0.000001) {
        points.push(current.center);
      } else {
        points.push(joinPoint(previous, current));
      }
    } else {
      points.push(previous.points[previous.points.length - 1], current.center, current.points[0]);
    }
    pushInnerPoints(points, current);
    previous = current;
  }
  if (previous !== null) {
    points.push(previous.points[previous.points.length - 1]);
  }
  return { points };
}

export function buildLaneGeometry(
  route: RouteLanes,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  includedSegments?: ReadonlySet<string>,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): LineGeometry[] {
  const geometries: LineGeometry[] = [];
  for (const path of route.paths) {
    let run: LanePathSegment[] = [];
    for (const segment of path) {
      const key = trackKey(segment.fromStationId, segment.toStationId);
      if (includedSegments !== undefined && !includedSegments.has(key)) {
        if (run.length > 0) {
          geometries.push(buildRun(run, route.routeId, positions, curves, gap, bundles));
          run = [];
        }
      } else {
        run.push(segment);
      }
    }
    if (run.length > 0) {
      geometries.push(buildRun(run, route.routeId, positions, curves, gap, bundles));
    }
  }
  return geometries;
}

export function geometryPath(geometries: LineGeometry[]): string {
  const commands: string[] = [];
  for (const geometry of geometries) {
    for (let index = 0; index < geometry.points.length; index += 1) {
      const point = geometry.points[index];
      let command = "L";
      if (index === 0) {
        command = "M";
      }
      // Two decimals is a hundredth of a map unit, far below a pixel even at full zoom.
      commands.push(`${command} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`);
    }
  }
  return commands.join(" ");
}

export type RouteCandidate = {
  route: RouteLanes;
  routeSegments: ReadonlyMap<string, Set<string>>;
};

function closestSegmentInRoute(
  route: RouteLanes,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  point: Point,
  gap: number,
  bundles: readonly TrackBundle[],
): { segment: LanePathSegment; distance: number } | null {
  let closest: LanePathSegment | null = null;
  let shortestDistance = Infinity;
  for (const path of route.paths) {
    for (const segment of path) {
      const drawn = offsetSegment(segment, route.routeId, positions, curves, gap, bundles);
      const distance = distanceToPolyline(point, drawn.points);
      if (distance < shortestDistance) {
        shortestDistance = distance;
        closest = segment;
      }
    }
  }
  if (closest === null) {
    return null;
  }
  return { segment: closest, distance: shortestDistance };
}

function routeIdForSegment(segment: LanePathSegment, routeSegments: ReadonlyMap<string, Set<string>>): string | null {
  const key = trackKey(segment.fromStationId, segment.toStationId);
  for (const [routeId, segments] of routeSegments) {
    if (segments.has(key)) {
      return routeId;
    }
  }
  return null;
}

export function nearestRouteId(
  route: RouteLanes,
  routeSegments: ReadonlyMap<string, Set<string>>,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  point: Point,
  gap = 0,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): string | null {
  const closest = closestSegmentInRoute(route, positions, curves, point, gap, bundles);
  if (closest === null) {
    return null;
  }
  return routeIdForSegment(closest.segment, routeSegments);
}

// Wide invisible hit strokes overlap on neighboring lanes, so check every family to pick
// the line actually closest to the pointer instead of whichever stroke sits last in the SVG.
export function nearestRouteAcrossFamilies(
  candidates: readonly RouteCandidate[],
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  point: Point,
  gap = 0,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): string | null {
  let bestRouteId: string | null = null;
  let shortestDistance = Infinity;
  for (const candidate of candidates) {
    const closest = closestSegmentInRoute(candidate.route, positions, curves, point, gap, bundles);
    if (closest === null || closest.distance >= shortestDistance) {
      continue;
    }
    const routeId = routeIdForSegment(closest.segment, candidate.routeSegments);
    if (routeId !== null) {
      shortestDistance = closest.distance;
      bestRouteId = routeId;
    }
  }
  return bestRouteId;
}
