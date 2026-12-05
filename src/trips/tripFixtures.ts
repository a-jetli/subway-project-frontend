import type { Journey, Leg, TripPoint } from "../api/types.ts";

export function placePoint(latitude = 40.75, longitude = -73.99): TripPoint {
  return { stationId: null, complexId: null, name: null, latitude, longitude };
}

export function stationPoint(
  stationId: string,
  complexId: string,
  name: string,
  latitude = 40.75,
  longitude = -73.99,
): TripPoint {
  return { stationId, complexId, name, latitude, longitude };
}

export function makeWalk(from: TripPoint, to: TripPoint, departure: string, arrival: string): Leg {
  return {
    type: "WALK", routeId: null, directionLabel: null, headsign: null, tripId: null,
    from, to, departure, arrival, stops: [],
  };
}

export function makeRide(overrides: Partial<Omit<Leg, "type">> = {}): Leg {
  const point = placePoint();
  return {
    type: "RIDE", routeId: "1", directionLabel: "Downtown", headsign: null, tripId: "trip-1",
    from: point, to: point, departure: "2026-12-04T22:00:00Z", arrival: "2026-12-04T22:10:00Z", stops: [],
    ...overrides,
  };
}

export function makeJourney(overrides: Partial<Journey> = {}): Journey {
  const legs = overrides.legs ?? [];
  let departure = "2026-12-04T22:00:00Z";
  let arrival = "2026-12-04T22:20:00Z";
  if (legs.length > 0) {
    departure = legs[0].departure;
    arrival = legs[legs.length - 1].arrival;
  }
  return { departure, arrival, rides: 1, longestWait: null, legs, ...overrides };
}
