import assert from "node:assert/strict";
import { test } from "node:test";
import type { Journey, TripPlan } from "../api/types.ts";
import type { TrackBundle } from "../map/trackBundles.ts";
import type { Coordinates } from "../map/webMercator.ts";
import { fastestJourney, segmentPoints, tripSegments } from "./tripRoute.ts";
import { makeJourney, makeRide, makeWalk, placePoint, stationPoint } from "./tripFixtures.ts";

const PLACE = placePoint(40.7484, -73.9857);
const HERALD_SQ = stationPoint("D17", "607", "34 St-Herald Sq", 40.7497, -73.9879);
const ATLANTIC = stationPoint("D24", "617", "Atlantic Av-Barclays Ctr", 40.6840, -73.9772);

const WALK = makeWalk(PLACE, HERALD_SQ, "2026-12-04T22:00:00Z", "2026-12-04T22:03:00Z");
const RIDE = makeRide({
  routeId: "B", headsign: "Brighton Beach", from: HERALD_SQ, to: ATLANTIC,
  departure: "2026-12-04T22:03:00Z", arrival: "2026-12-04T22:21:00Z",
  stops: [
    { stationId: "D17", complexId: "607", name: "34 St-Herald Sq", time: "2026-12-04T22:03:00Z" },
    { stationId: "D20", complexId: "167", name: "W 4 St-Wash Sq", time: "2026-12-04T22:08:00Z" },
    { stationId: "D24", complexId: "617", name: "Atlantic Av-Barclays Ctr", time: "2026-12-04T22:21:00Z" },
  ],
});

function plan(journeys: Journey[]): TripPlan {
  return { askedFor: "2026-12-04T22:00:00Z", journeys, closuresAvoided: [] };
}

const COORDINATES = new Map<string, Coordinates>([
  ["D17", { latitude: 40.7497, longitude: -73.9879 }],
  ["D20", { latitude: 40.7323, longitude: -74.0005 }],
  ["D24", { latitude: 40.6840, longitude: -73.9772 }],
]);

test("the fastest journey wins even when the backend lists it second", () => {
  const direct = makeJourney({ arrival: "2026-12-04T22:25:00Z", rides: 1 });
  const withChange = makeJourney({ arrival: "2026-12-04T22:21:00Z", rides: 2 });

  assert.equal(fastestJourney(plan([direct, withChange])), withChange);
});

test("a tie on arrival goes to fewer rides", () => {
  const twoRides = makeJourney({ arrival: "2026-12-04T22:21:00Z", rides: 2 });
  const oneRide = makeJourney({ arrival: "2026-12-04T22:21:00Z", rides: 1 });

  assert.equal(fastestJourney(plan([twoRides, oneRide])), oneRide);
});

test("no journeys means no fastest journey", () => {
  assert.equal(fastestJourney(plan([])), null);
});

test("a walk then a ride become a straight walk and a ride through every stop", () => {
  const segments = tripSegments(makeJourney({ legs: [WALK, RIDE] }), COORDINATES);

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

  const segments = tripSegments(makeJourney({ legs: [RIDE] }), partial);

  assert.equal(segments[0].points.length, 2);
});

test("segmentPoints lists every point of every segment, for fitting the camera", () => {
  const segments = tripSegments(makeJourney({ legs: [WALK, RIDE] }), COORDINATES);

  assert.equal(segmentPoints(segments).length, 5);
});

test("a ride follows the track's bends between its stops", () => {
  const bend = { latitude: 40.74, longitude: -73.99 };
  const curves = new Map([["D17:D20", { fromStationId: "D17", points: [COORDINATES.get("D17")!, bend, COORDINATES.get("D20")!] }]]);
  const segments = tripSegments(makeJourney({ legs: [RIDE] }), COORDINATES, curves);
  assert.deepEqual(segments[0].points, [COORDINATES.get("D17"), bend, COORDINATES.get("D20"), COORDINATES.get("D24")]);
});

test("a ride through a bundled corridor follows its bundled lane at the current lane gap", () => {
  const bundles: TrackBundle[] = [{
    name: "Test ride bundle",
    guide: ["D17", "D20"],
    lanes: [{ stationIds: ["D17", "D20"], route: "B", lane: 2 }],
  }];
  const withoutGap = tripSegments(makeJourney({ legs: [RIDE] }), COORDINATES, new Map(), 0, bundles);
  const withGap = tripSegments(makeJourney({ legs: [RIDE] }), COORDINATES, new Map(), 20, bundles);
  assert.ok(withGap[0].points.length > withoutGap[0].points.length, "outer lane adds tapered points along the bundled lane");
  assert.deepEqual(withGap[0].points[0], COORDINATES.get("D17"));
  assert.deepEqual(withGap[0].points[withGap[0].points.length - 1], COORDINATES.get("D24"));
});
