import type { Journey, TripPlan } from "../api/types.ts";
import { trackKey } from "../map/families.ts";
import { MAP_ORIGIN, localPoint } from "../map/localCoordinates.ts";
import { TRACK_BUNDLES, bundledSegment, findBundledLane } from "../map/trackBundles.ts";
import type { TrackBundle } from "../map/trackBundles.ts";
import { curveBetween } from "../map/trackCurves.ts";
import type { TrackCurve, TrackCurves } from "../map/trackCurves.ts";
import { fromWorld, toWorld } from "../map/webMercator.ts";
import type { Coordinates, Point } from "../map/webMercator.ts";

// One piece of a trip as the map draws it: a ride through its stations, or a straight-line walk.
export type RouteSegment =
  | { kind: "ride"; routeId: string; points: Coordinates[] }
  | { kind: "walk"; points: Coordinates[] };

// The owner's rule (design.md, Trip view): the fastest option opens first. A tie goes to fewer rides.
// The backend lists options fewest rides first, so the first is often slower.
export function fastestJourney(plan: TripPlan): Journey | null {
  let fastest: Journey | null = null;
  for (const journey of plan.journeys) {
    if (fastest === null) {
      fastest = journey;
      continue;
    }
    const arrival = Date.parse(journey.arrival);
    const fastestArrival = Date.parse(fastest.arrival);
    const arrivesSooner = arrival < fastestArrival;
    const sameTimeFewerRides = arrival === fastestArrival && journey.rides < fastest.rides;
    if (arrivesSooner || sameTimeFewerRides) {
      fastest = journey;
    }
  }
  return fastest;
}

// The track's bends between two stops of a ride, without the stops themselves.
function trackBends(fromId: string, toId: string, curves: TrackCurves<Coordinates>): Coordinates[] {
  const curve = curveBetween(fromId, toId, curves);
  if (curve === null) {
    return [];
  }
  return curve.slice(1, curve.length - 1);
}

function toCoordinates(point: Point): Coordinates {
  return fromWorld({ x: point.x + MAP_ORIGIN.x, y: point.y + MAP_ORIGIN.y });
}

function sameCoordinates(first: Coordinates, second: Coordinates): boolean {
  return Math.abs(first.latitude - second.latitude) < 1e-7 && Math.abs(first.longitude - second.longitude) < 1e-7;
}

function pushIfNew(points: Coordinates[], next: Coordinates): void {
  const last = points[points.length - 1];
  if (last === undefined || !sameCoordinates(last, next)) {
    points.push(next);
  }
}

// Convert only the stations and curves a matching bundle touches into local map points,
// so the pink trip route follows the same bundled lane as the drawn subway line.
function bundledRidePoints(
  fromId: string,
  toId: string,
  routeId: string,
  stationCoordinates: Map<string, Coordinates>,
  curves: TrackCurves<Coordinates>,
  laneGap: number,
  bundles: readonly TrackBundle[],
): Coordinates[] | null {
  const match = findBundledLane(fromId, toId, routeId, bundles);
  if (match === null) {
    return null;
  }
  const neededIds = [fromId, toId, ...match.bundle.guide];
  const localPositions = new Map<string, Point>();
  for (const stationId of neededIds) {
    const coordinates = stationCoordinates.get(stationId);
    if (coordinates !== undefined) {
      localPositions.set(stationId, localPoint(toWorld(coordinates)));
    }
  }
  const localCurves = new Map<string, TrackCurve<Point>>();
  for (let index = 1; index < match.bundle.guide.length; index += 1) {
    const firstId = match.bundle.guide[index - 1];
    const secondId = match.bundle.guide[index];
    const curve = curveBetween(firstId, secondId, curves);
    if (curve !== null) {
      const localPoints: Point[] = [];
      for (const coordinates of curve) {
        localPoints.push(localPoint(toWorld(coordinates)));
      }
      localCurves.set(trackKey(firstId, secondId), { fromStationId: firstId, points: localPoints });
    }
  }
  const bundled = bundledSegment(fromId, toId, routeId, localPositions, localCurves, laneGap, bundles);
  if (bundled === null) {
    return null;
  }
  const result: Coordinates[] = [];
  for (const point of bundled.points) {
    result.push(toCoordinates(point));
  }
  return result;
}

// A ride's stops carry station IDs only, so their spots come from stationCoordinates. A stop missing
// from it is skipped. Between two stops the ride follows the bundled lane or real track when available.
// A walk runs straight between its two ends, which the backend always sends with coordinates.
export function tripSegments(
  journey: Journey,
  stationCoordinates: Map<string, Coordinates>,
  curves: TrackCurves<Coordinates> = new Map(),
  laneGap = 0,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): RouteSegment[] {
  const segments: RouteSegment[] = [];
  for (const leg of journey.legs) {
    if (leg.type === "WALK") {
      const from = { latitude: leg.from.latitude, longitude: leg.from.longitude };
      const to = { latitude: leg.to.latitude, longitude: leg.to.longitude };
      segments.push({ kind: "walk", points: [from, to] });
      continue;
    }
    const stops: { stationId: string; point: Coordinates }[] = [];
    for (const stop of leg.stops) {
      const point = stationCoordinates.get(stop.stationId);
      if (point !== undefined) {
        stops.push({ stationId: stop.stationId, point });
      }
    }
    const points: Coordinates[] = [];
    for (let index = 0; index < stops.length; index += 1) {
      const current = stops[index];
      if (index === 0) {
        points.push(current.point);
        continue;
      }
      const previous = stops[index - 1];
      let bundled: Coordinates[] | null = null;
      if (leg.routeId !== null) {
        bundled = bundledRidePoints(previous.stationId, current.stationId, leg.routeId, stationCoordinates, curves, laneGap, bundles);
      }
      if (bundled !== null) {
        for (const point of bundled) {
          pushIfNew(points, point);
        }
        const isLastStop = index === stops.length - 1;
        if (isLastStop) {
          pushIfNew(points, current.point);
        }
      } else {
        pushIfNew(points, previous.point);
        for (const bend of trackBends(previous.stationId, current.stationId, curves)) {
          points.push(bend);
        }
        points.push(current.point);
      }
    }
    if (points.length >= 2 && leg.routeId !== null) {
      segments.push({ kind: "ride", routeId: leg.routeId, points });
    }
  }
  return segments;
}

// Every point on the route, for fitting the camera to the whole trip.
export function segmentPoints(segments: RouteSegment[]): Coordinates[] {
  const points: Coordinates[] = [];
  for (const segment of segments) {
    for (const point of segment.points) {
      points.push(point);
    }
  }
  return points;
}
