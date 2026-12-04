import type { LanePathSegment, RouteLanes } from "./lanes.ts";
import { trackKey } from "./families.ts";
import type { Point } from "./webMercator.ts";

export type LineGeometry = { points: Point[] };
export const MITER_LIMIT = 2;
type OffsetSegment = { from: Point; to: Point; center: Point; offset: number };

function offsetSegment(segment: LanePathSegment, positions: ReadonlyMap<string, Point>, gap: number): OffsetSegment {
  const from = positions.get(segment.fromStationId)!;
  const to = positions.get(segment.toStationId)!;
  const x = to.x - from.x;
  const y = to.y - from.y;
  const length = Math.hypot(x, y);
  const normal = { x: -y / length, y: x / length };
  const alignment = normal.x * segment.normal.x + normal.y * segment.normal.y;
  let offset = segment.laneIndex * gap;
  if (alignment < 0) {
    offset = -offset;
  }
  return {
    from: { x: from.x + normal.x * offset, y: from.y + normal.y * offset },
    to: { x: to.x + normal.x * offset, y: to.y + normal.y * offset },
    center: from,
    offset,
  };
}

function cross(first: Point, second: Point): number {
  return first.x * second.y - first.y * second.x;
}

function joinPoint(before: OffsetSegment, after: OffsetSegment): Point {
  const firstDirection = { x: before.to.x - before.from.x, y: before.to.y - before.from.y };
  const secondDirection = { x: after.to.x - after.from.x, y: after.to.y - after.from.y };
  const denominator = cross(firstDirection, secondDirection);
  if (Math.abs(denominator) < 0.000001) {
    return before.to;
  }
  const between = { x: after.from.x - before.from.x, y: after.from.y - before.from.y };
  const amount = cross(between, secondDirection) / denominator;
  const intersection = {
    x: before.from.x + firstDirection.x * amount,
    y: before.from.y + firstDirection.y * amount,
  };
  const x = intersection.x - after.center.x;
  const y = intersection.y - after.center.y;
  const distance = Math.hypot(x, y);
  const limit = Math.abs(after.offset) * MITER_LIMIT;
  if (distance > limit && distance > 0) {
    return { x: after.center.x + x * limit / distance, y: after.center.y + y * limit / distance };
  }
  return intersection;
}

function buildRun(segments: LanePathSegment[], positions: ReadonlyMap<string, Point>, gap: number): LineGeometry {
  const points: Point[] = [];
  let previous: OffsetSegment | null = null;
  for (const segment of segments) {
    const current = offsetSegment(segment, positions, gap);
    if (previous === null) {
      points.push(current.from);
    } else if (Math.abs(previous.offset - current.offset) < 0.000001) {
      points.push(joinPoint(previous, current));
    } else {
      points.push(previous.to, current.center, current.from);
    }
    previous = current;
  }
  if (previous !== null) {
    points.push(previous.to);
  }
  return { points };
}

export function buildLaneGeometry(
  route: RouteLanes,
  positions: ReadonlyMap<string, Point>,
  gap: number,
  includedSegments?: ReadonlySet<string>,
): LineGeometry[] {
  const geometries: LineGeometry[] = [];
  for (const path of route.paths) {
    let run: LanePathSegment[] = [];
    for (const segment of path) {
      const key = trackKey(segment.fromStationId, segment.toStationId);
      if (includedSegments !== undefined && !includedSegments.has(key)) {
        if (run.length > 0) {
          geometries.push(buildRun(run, positions, gap));
          run = [];
        }
      } else {
        run.push(segment);
      }
    }
    if (run.length > 0) {
      geometries.push(buildRun(run, positions, gap));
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

function distanceToSegment(point: Point, from: Point, to: Point): number {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const lengthSquared = x * x + y * y;
  let amount = 0;
  if (lengthSquared > 0) {
    amount = Math.max(0, Math.min(1, ((point.x - from.x) * x + (point.y - from.y) * y) / lengthSquared));
  }
  return Math.hypot(point.x - from.x - amount * x, point.y - from.y - amount * y);
}

export function nearestRouteId(route: RouteLanes, routeSegments: ReadonlyMap<string, Set<string>>, positions: ReadonlyMap<string, Point>, point: Point): string | null {
  let closest: LanePathSegment | null = null;
  let shortestDistance = Infinity;
  for (const path of route.paths) {
    for (const segment of path) {
      const distance = distanceToSegment(point, positions.get(segment.fromStationId)!, positions.get(segment.toStationId)!);
      if (distance < shortestDistance) {
        shortestDistance = distance;
        closest = segment;
      }
    }
  }
  if (closest === null) {
    return null;
  }
  const key = trackKey(closest.fromStationId, closest.toStationId);
  for (const [routeId, segments] of routeSegments) {
    if (segments.has(key)) {
      return routeId;
    }
  }
  return null;
}
