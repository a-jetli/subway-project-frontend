import { trackKey } from "./families.ts";
import type { Point } from "./webMercator.ts";

// The real track between two neighboring stations (/api/tracks), starting at fromStationId.
// P is a map point or latitude/longitude, so the trip route and the map share one lookup.
export type TrackCurve<P> = { fromStationId: string; points: P[] };
export type TrackCurves<P> = ReadonlyMap<string, TrackCurve<P>>;

// Offset corners on a sharp bend are capped at this many lane widths, so a lane can't spike outward.
const MITER_LIMIT = 2;

export function curveLookup<P>(tracks: { stationIds: [string, string]; points: P[] }[]): Map<string, TrackCurve<P>> {
  const curves = new Map<string, TrackCurve<P>>();
  for (const track of tracks) {
    const key = trackKey(track.stationIds[0], track.stationIds[1]);
    curves.set(key, { fromStationId: track.stationIds[0], points: track.points });
  }
  return curves;
}

// The curve in travel order from one station to the next, or null when the schedule has no shape for it.
export function curveBetween<P>(fromId: string, toId: string, curves: TrackCurves<P>): P[] | null {
  const curve = curves.get(trackKey(fromId, toId));
  if (curve === undefined) {
    return null;
  }
  if (curve.fromStationId === fromId) {
    return curve.points;
  }
  return [...curve.points].reverse();
}

// The map path between two stations: the curve with its ends pinned to the station dots, else a straight line.
export function trackPoints(fromId: string, toId: string, curves: TrackCurves<Point>, positions: ReadonlyMap<string, Point>): Point[] | null {
  const from = positions.get(fromId);
  const to = positions.get(toId);
  if (from === undefined || to === undefined) {
    return null;
  }
  const curve = curveBetween(fromId, toId, curves);
  if (curve === null || curve.length < 2) {
    return [from, to];
  }
  const inner = curve.slice(1, curve.length - 1);
  return [from, ...inner, to];
}

function leftNormal(from: Point, to: Point): Point | null {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const length = Math.hypot(x, y);
  if (length === 0) {
    return null;
  }
  return { x: -y / length, y: x / length };
}

// At a corner the offset point sits on the bisector, pushed out so both edges stay `offset` away.
function cornerNormal(before: Point, after: Point): Point {
  const sum = { x: before.x + after.x, y: before.y + after.y };
  const length = Math.hypot(sum.x, sum.y);
  if (length < 0.000001) {
    return after;
  }
  const bisector = { x: sum.x / length, y: sum.y / length };
  const cosine = bisector.x * after.x + bisector.y * after.y;
  const stretch = Math.min(1 / cosine, MITER_LIMIT);
  return { x: bisector.x * stretch, y: bisector.y * stretch };
}

function withoutRepeats(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last === undefined || last.x !== point.x || last.y !== point.y) {
      result.push(point);
    }
  }
  return result;
}

// Shift a path sideways by `offset` map units; positive is to the right of the travel direction on screen.
export function offsetPolyline(points: Point[], offset: number): Point[] {
  const path = withoutRepeats(points);
  if (offset === 0 || path.length < 2) {
    return path;
  }
  const result: Point[] = [];
  for (let index = 0; index < path.length; index += 1) {
    let before: Point | null = null;
    let after: Point | null = null;
    if (index > 0) {
      before = leftNormal(path[index - 1], path[index]);
    }
    if (index < path.length - 1) {
      after = leftNormal(path[index], path[index + 1]);
    }
    let normal = after ?? before!;
    if (before !== null && after !== null) {
      normal = cornerNormal(before, after);
    }
    result.push({ x: path[index].x + normal.x * offset, y: path[index].y + normal.y * offset });
  }
  return result;
}

export type PathSpot = { point: Point; direction: Point | null };

// The spot `progress` (0 to 1) of the way along a path by length, and which way the path runs there.
export function pointAlong(points: Point[], progress: number): PathSpot {
  const path = withoutRepeats(points);
  if (path.length < 2) {
    return { point: path[0], direction: null };
  }
  let total = 0;
  for (let index = 1; index < path.length; index += 1) {
    total += Math.hypot(path[index].x - path[index - 1].x, path[index].y - path[index - 1].y);
  }
  let remaining = Math.min(Math.max(progress, 0), 1) * total;
  for (let index = 1; index < path.length; index += 1) {
    const from = path[index - 1];
    const to = path[index];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const isLastEdge = index === path.length - 1;
    if (remaining <= length || isLastEdge) {
      const amount = Math.min(remaining / length, 1);
      const direction = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
      return { point: { x: from.x + (to.x - from.x) * amount, y: from.y + (to.y - from.y) * amount }, direction };
    }
    remaining -= length;
  }
  return { point: path[path.length - 1], direction: null };
}

function distanceToEdge(point: Point, from: Point, to: Point): number {
  const x = to.x - from.x;
  const y = to.y - from.y;
  const lengthSquared = x * x + y * y;
  let amount = 0;
  if (lengthSquared > 0) {
    amount = Math.max(0, Math.min(1, ((point.x - from.x) * x + (point.y - from.y) * y) / lengthSquared));
  }
  return Math.hypot(point.x - from.x - amount * x, point.y - from.y - amount * y);
}

export function distanceToPolyline(point: Point, points: Point[]): number {
  let shortest = Infinity;
  for (let index = 1; index < points.length; index += 1) {
    shortest = Math.min(shortest, distanceToEdge(point, points[index - 1], points[index]));
  }
  return shortest;
}
