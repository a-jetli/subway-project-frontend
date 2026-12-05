import assert from "node:assert/strict";
import { test } from "node:test";
import type { TripPoint } from "../api/types.ts";
import { tripSteps } from "./tripSteps.ts";
import { makeJourney, makeRide, makeWalk, placePoint, stationPoint } from "./tripFixtures.ts";

const PLACE = placePoint(40.75, -73.99);
const PENN = stationPoint("A28", "164", "34 St-Penn Station", 40.75, -73.99);
const WEST_4 = stationPoint("A32", "167", "W 4 St-Wash Sq", 40.73, -74);
const BROADWAY = stationPoint("D21", "628", "Broadway-Lafayette St", 40.73, -74);
const DELANCEY = stationPoint("D22", "625", "Delancey St-Essex St", 40.72, -73.99);

const FIRST_RIDE = makeRide({
  routeId: "A", directionLabel: "Downtown", headsign: "Far Rockaway-Mott Av",
  from: PENN, to: WEST_4, departure: "2026-12-04T22:03:00Z", arrival: "2026-12-04T22:13:00Z",
  stops: [
    { stationId: "A28", complexId: "164", name: "34 St-Penn Station", time: "2026-12-04T22:03:00Z" },
    { stationId: "A31", complexId: "168", name: "14 St", time: "2026-12-04T22:08:00Z" },
    { stationId: "A32", complexId: "167", name: "W 4 St-Wash Sq", time: "2026-12-04T22:13:00Z" },
  ],
});
const SECOND_RIDE = makeRide({
  routeId: "F", directionLabel: "Downtown", headsign: "Coney Island-Stillwell Av", tripId: "trip-2",
  from: BROADWAY, to: DELANCEY, departure: "2026-12-04T22:17:00Z", arrival: "2026-12-04T22:19:00Z",
  stops: [
    { stationId: "D21", complexId: "628", name: "Broadway-Lafayette St", time: "2026-12-04T22:17:00Z" },
    { stationId: "D22", complexId: "625", name: "Delancey St-Essex St", time: "2026-12-04T22:19:00Z" },
  ],
});

test("place ends and a transfer walk stay in journey order", () => {
  const trip = makeJourney({
    rides: 2,
    legs: [
      makeWalk(PLACE, PENN, "2026-12-04T22:00:00Z", "2026-12-04T22:02:40Z"),
      FIRST_RIDE,
      makeWalk(WEST_4, BROADWAY, "2026-12-04T22:13:00Z", "2026-12-04T22:16:00Z"),
      SECOND_RIDE,
      makeWalk(DELANCEY, PLACE, "2026-12-04T22:19:00Z", "2026-12-04T22:21:00Z"),
    ],
  });

  assert.deepEqual(tripSteps(trip, "Home", "Dhamaka"), [
    { kind: "walk", toName: "34 St-Penn Station", minutes: 3 },
    {
      kind: "ride", routeId: "A", toward: "Far Rockaway-Mott Av",
      fromName: "34 St-Penn Station", toName: "W 4 St-Wash Sq",
      departureText: "5:03 PM", arrivalText: "5:13 PM", minutes: 10, stopCount: 2,
    },
    { kind: "walk", toName: "Broadway-Lafayette St", minutes: 3 },
    {
      kind: "ride", routeId: "F", toward: "Coney Island-Stillwell Av",
      fromName: "Broadway-Lafayette St", toName: "Delancey St-Essex St",
      departureText: "5:17 PM", arrivalText: "5:19 PM", minutes: 2, stopCount: 1,
    },
    { kind: "walk", toName: "Dhamaka", minutes: 2 },
  ]);
});

test("a walk inside one station complex is a change of trains", () => {
  const westFourOtherPlatform: TripPoint = { ...WEST_4, stationId: "D20" };
  const steps = tripSteps(
    makeJourney({ legs: [makeWalk(WEST_4, westFourOtherPlatform, "2026-12-04T22:13:00Z", "2026-12-04T22:16:00Z")] }),
    "Start",
    "Dhamaka",
  );
  assert.deepEqual(steps, [{ kind: "change", stationName: "W 4 St-Wash Sq", minutes: 3 }]);
});

test("a station to station trip needs no walk steps", () => {
  const trip = makeJourney({ legs: [SECOND_RIDE] });

  assert.deepEqual(tripSteps(trip, "Broadway-Lafayette St", "Delancey St-Essex St"), [
    {
      kind: "ride", routeId: "F", toward: "Coney Island-Stillwell Av",
      fromName: "Broadway-Lafayette St", toName: "Delancey St-Essex St",
      departureText: "5:17 PM", arrivalText: "5:19 PM", minutes: 2, stopCount: 1,
    },
  ]);
});

test("a missing headsign uses the platform sign, then null", () => {
  const withoutHeadsign = { ...FIRST_RIDE, headsign: null };
  const withoutDirection = { ...withoutHeadsign, directionLabel: null };

  assert.deepEqual(tripSteps(makeJourney({ legs: [withoutHeadsign] }), "Penn", "West 4"), [
    {
      kind: "ride", routeId: "A", toward: "Downtown",
      fromName: "34 St-Penn Station", toName: "W 4 St-Wash Sq",
      departureText: "5:03 PM", arrivalText: "5:13 PM", minutes: 10, stopCount: 2,
    },
  ]);
  assert.deepEqual(tripSteps(makeJourney({ legs: [withoutDirection] }), "Penn", "West 4"), [
    {
      kind: "ride", routeId: "A", toward: null,
      fromName: "34 St-Penn Station", toName: "W 4 St-Wash Sq",
      departureText: "5:03 PM", arrivalText: "5:13 PM", minutes: 10, stopCount: 2,
    },
  ]);
});

test("walks below 30 seconds are skipped and a 30 second walk is one minute", () => {
  const shortWalk = makeWalk(PLACE, PENN, "2026-12-04T22:02:31Z", "2026-12-04T22:03:00Z");
  const halfMinuteWalk = { ...shortWalk, departure: "2026-12-04T22:02:30Z" };

  assert.deepEqual(tripSteps(makeJourney({ legs: [shortWalk] }), "Home", "Penn"), []);
  assert.deepEqual(tripSteps(makeJourney({ legs: [halfMinuteWalk] }), "Home", "Penn"), [
    { kind: "walk", toName: "34 St-Penn Station", minutes: 1 },
  ]);
});

test("a short ride is at least one minute and unnamed ends use the chosen names", () => {
  const shortRide = {
    ...SECOND_RIDE, from: PLACE, to: PLACE, arrival: "2026-12-04T22:17:20Z",
  };
  const steps = tripSteps(makeJourney({ legs: [shortRide] }), "Start", "Destination");

  assert.deepEqual(steps, [
    {
      kind: "ride", routeId: "F", toward: "Coney Island-Stillwell Av",
      fromName: "Start", toName: "Destination", departureText: "5:17 PM", arrivalText: "5:17 PM", minutes: 1, stopCount: 1,
    },
  ]);
});
