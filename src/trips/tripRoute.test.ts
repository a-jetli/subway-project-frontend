import assert from "node:assert/strict";
import { test } from "node:test";
import type { Journey, Leg, TripPlan } from "../api/types.ts";
import type { TrackBundle } from "../map/trackBundles.ts";
import type { Coordinates } from "../map/webMercator.ts";
import { fastestJourney, segmentPoints, tripSegments } from "./tripRoute.ts";

const PLACE = { stationId: null, complexId: null, name: null, latitude: 40.7484, longitude: -73.9857 };
const HERALD_SQ = { stationId: "D17", complexId: "607", name: "34 St-Herald Sq", latitude: 40.7497, longitude: -73.9879 };
const ATLANTIC = { stationId: "D24", complexId: "617", name: "Atlantic Av-Barclays Ctr", latitude: 40.6840, longitude: -73.9772 };

const WALK: Leg = {
  type: "WALK", routeId: null, directionLabel: null, headsign: null, tripId: null,
  from: PLACE, to: HERALD_SQ, departure: "2026-12-04T22:00:00Z", arrival: "2026-12-04T22:03:00Z", stops: [],
};
const RIDE: Leg = {
  type: "RIDE", routeId: "B", directionLabel: "Downtown", headsign: "Brighton Beach", tripId: "trip-1",
  from: HERALD_SQ, to: ATLANTIC, departure: "2026-12-04T22:03:00Z", arrival: "2026-12-04T22:21:00Z",
  stops: [
    { stationId: "D17", complexId: "607", name: "34 St-Herald Sq", time: "2026-12-04T22:03:00Z" },
    { stationId: "D20", complexId: "167", name: "W 4 St-Wash Sq", time: "2026-12-04T22:08:00Z" },
    { stationId: "D24", complexId: "617", name: "Atlantic Av-Barclays Ctr", time: "2026-12-04T22:21:00Z" },
  ],
};

function journey(arrival: string, rides: number): Journey {
  return { departure: "2026-12-04T22:00:00Z", arrival, rides, longestWait: null, legs: [] };
}

function plan(journeys: Journey[]): TripPlan {
  return { askedFor: "2026-12-04T22:00:00Z", journeys, closuresAvoided: [] };
}

const COORDINATES = new Map<string, Coordinates>([
  ["D17", { latitude: 40.7497, longitude: -73.9879 }],
  ["D20", { latitude: 40.7323, longitude: -74.0005 }],
  ["D24", { latitude: 40.6840, longitude: -73.9772 }],
]);

test("the fastest journey wins even when the backend lists it second", () => {
  const direct = journey("2026-12-04T22:25:00Z", 1);
  const withChange = journey("2026-12-04T22:21:00Z", 2);

  assert.equal(fastestJourney(plan([direct, withChange])), withChange);
});

test("a tie on arrival goes to fewer rides", () => {
  const twoRides = journey("2026-12-04T22:21:00Z", 2);
  const oneRide = journey("2026-12-04T22:21:00Z", 1);

  assert.equal(fastestJourney(plan([twoRides, oneRide])), oneRide);
});

test("no journeys means no fastest journey", () => {
  assert.equal(fastestJourney(plan([])), null);
});

test("a walk then a ride become a straight walk and a ride through every stop", () => {
  const segments = tripSegments({ ...journey("2026-12-04T22:21:00Z", 1), legs: [WALK, RIDE] }, COORDINATES);

  assert.equal(segments.length, 2);
  assert.deepEqual(segments[0], {
    kind: "walk",
    points: [{ latitude: 40.7484, longitude: -73.9857 }, { latitude: 40.7497, longitude: -73.9879 }],
  });
  assert.equal(segments[1].kind, "ride");
  assert.equal(segments[1].points.length, 3);
});

test("a ride stop with no known coordinates is skipped, not drawn at 0,0", () => {
  const partial = new Map<string, Coordinates>([
    ["D17", { latitude: 40.7497, longitude: -73.9879 }],
    ["D24", { latitude: 40.6840, longitude: -73.9772 }],
  ]);

  const segments = tripSegments({ ...journey("2026-12-04T22:21:00Z", 1), legs: [RIDE] }, partial);

  assert.equal(segments[0].points.length, 2);
});

test("segmentPoints lists every point of every segment, for fitting the camera", () => {
  const segments = tripSegments({ ...journey("2026-12-04T22:21:00Z", 1), legs: [WALK, RIDE] }, COORDINATES);

  assert.equal(segmentPoints(segments).length, 5);
});

test("a ride follows the track's bends between its stops", () => {
  const bend = { latitude: 40.74, longitude: -73.99 };
  const curves = new Map([["D17:D20", { fromStationId: "D17", points: [COORDINATES.get("D17")!, bend, COORDINATES.get("D20")!] }]]);
  const segments = tripSegments({ ...journey("2026-12-04T22:21:00Z", 1), legs: [RIDE] }, COORDINATES, curves);
  assert.deepEqual(segments[0].points, [COORDINATES.get("D17"), bend, COORDINATES.get("D20"), COORDINATES.get("D24")]);
});

test("a ride through a bundled corridor follows its bundled lane at the current lane gap", () => {
  const bundles: TrackBundle[] = [{
    name: "Test ride bundle",
    guide: ["D17", "D20"],
    lanes: [{ stationIds: ["D17", "D20"], route: "B", lane: 2 }],
  }];
  const withoutGap = tripSegments({ ...journey("2026-12-04T22:21:00Z", 1), legs: [RIDE] }, COORDINATES, new Map(), 0, bundles);
  const withGap = tripSegments({ ...journey("2026-12-04T22:21:00Z", 1), legs: [RIDE] }, COORDINATES, new Map(), 20, bundles);
  assert.ok(withGap[0].points.length > withoutGap[0].points.length, "outer lane adds tapered points along the bundled lane");
  assert.deepEqual(withGap[0].points[0], COORDINATES.get("D17"));
  assert.deepEqual(withGap[0].points[withGap[0].points.length - 1], COORDINATES.get("D24"));
});
