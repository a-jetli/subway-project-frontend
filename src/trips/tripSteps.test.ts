import assert from "node:assert/strict";
import { test } from "node:test";
import type { Journey, Leg, TripPoint } from "../api/types.ts";
import { tripSteps } from "./tripSteps.ts";

const PLACE: TripPoint = {
  stationId: null, complexId: null, name: null, latitude: 40.75, longitude: -73.99,
};
const PENN: TripPoint = {
  stationId: "A28", complexId: "164", name: "34 St-Penn Station", latitude: 40.75, longitude: -73.99,
};
const WEST_4: TripPoint = {
  stationId: "A32", complexId: "167", name: "W 4 St-Wash Sq", latitude: 40.73, longitude: -74,
};
const BROADWAY: TripPoint = {
  stationId: "D21", complexId: "628", name: "Broadway-Lafayette St", latitude: 40.73, longitude: -74,
};
const DELANCEY: TripPoint = {
  stationId: "D22", complexId: "625", name: "Delancey St-Essex St", latitude: 40.72, longitude: -73.99,
};

const FIRST_RIDE: Leg = {
  type: "RIDE", routeId: "A", directionLabel: "Downtown", headsign: "Far Rockaway-Mott Av", tripId: "trip-1",
  from: PENN, to: WEST_4, departure: "2026-12-04T22:03:00Z", arrival: "2026-12-04T22:13:00Z",
  stops: [
    { stationId: "A28", complexId: "164", name: "34 St-Penn Station", time: "2026-12-04T22:03:00Z" },
    { stationId: "A31", complexId: "168", name: "14 St", time: "2026-12-04T22:08:00Z" },
    { stationId: "A32", complexId: "167", name: "W 4 St-Wash Sq", time: "2026-12-04T22:13:00Z" },
  ],
};
const SECOND_RIDE: Leg = {
  type: "RIDE", routeId: "F", directionLabel: "Downtown", headsign: "Coney Island-Stillwell Av", tripId: "trip-2",
  from: BROADWAY, to: DELANCEY, departure: "2026-12-04T22:17:00Z", arrival: "2026-12-04T22:19:00Z",
  stops: [
    { stationId: "D21", complexId: "628", name: "Broadway-Lafayette St", time: "2026-12-04T22:17:00Z" },
    { stationId: "D22", complexId: "625", name: "Delancey St-Essex St", time: "2026-12-04T22:19:00Z" },
  ],
};

function walk(from: TripPoint, to: TripPoint, departure: string, arrival: string): Leg {
  return {
    type: "WALK", routeId: null, directionLabel: null, headsign: null, tripId: null,
    from, to, departure, arrival, stops: [],
  };
}

function journey(legs: Leg[]): Journey {
  return {
    departure: legs[0].departure,
    arrival: legs[legs.length - 1].arrival,
    rides: 2,
    longestWait: null,
    legs,
  };
}

test("place ends and a transfer walk stay in journey order", () => {
  const trip = journey([
    walk(PLACE, PENN, "2026-12-04T22:00:00Z", "2026-12-04T22:02:40Z"),
    FIRST_RIDE,
    walk(WEST_4, BROADWAY, "2026-12-04T22:13:00Z", "2026-12-04T22:16:00Z"),
    SECOND_RIDE,
    walk(DELANCEY, PLACE, "2026-12-04T22:19:00Z", "2026-12-04T22:21:00Z"),
  ]);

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
    journey([walk(WEST_4, westFourOtherPlatform, "2026-12-04T22:13:00Z", "2026-12-04T22:16:00Z")]),
    "Start",
    "Dhamaka",
  );
  assert.deepEqual(steps, [{ kind: "change", stationName: "W 4 St-Wash Sq", minutes: 3 }]);
});

test("a station to station trip needs no walk steps", () => {
  const trip = { ...journey([SECOND_RIDE]), rides: 1 };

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

  assert.deepEqual(tripSteps(journey([withoutHeadsign]), "Penn", "West 4"), [
    {
      kind: "ride", routeId: "A", toward: "Downtown",
      fromName: "34 St-Penn Station", toName: "W 4 St-Wash Sq",
      departureText: "5:03 PM", arrivalText: "5:13 PM", minutes: 10, stopCount: 2,
    },
  ]);
  assert.deepEqual(tripSteps(journey([withoutDirection]), "Penn", "West 4"), [
    {
      kind: "ride", routeId: "A", toward: null,
      fromName: "34 St-Penn Station", toName: "W 4 St-Wash Sq",
      departureText: "5:03 PM", arrivalText: "5:13 PM", minutes: 10, stopCount: 2,
    },
  ]);
});

test("walks below 30 seconds are skipped and a 30 second walk is one minute", () => {
  const shortWalk = walk(PLACE, PENN, "2026-12-04T22:02:31Z", "2026-12-04T22:03:00Z");
  const halfMinuteWalk = { ...shortWalk, departure: "2026-12-04T22:02:30Z" };

  assert.deepEqual(tripSteps(journey([shortWalk]), "Home", "Penn"), []);
  assert.deepEqual(tripSteps(journey([halfMinuteWalk]), "Home", "Penn"), [
    { kind: "walk", toName: "34 St-Penn Station", minutes: 1 },
  ]);
});

test("a short ride is at least one minute and unnamed ends use the chosen names", () => {
  const shortRide = {
    ...SECOND_RIDE, from: PLACE, to: PLACE, arrival: "2026-12-04T22:17:20Z",
  };
  const steps = tripSteps(journey([shortRide]), "Start", "Destination");

  assert.deepEqual(steps, [
    {
      kind: "ride", routeId: "F", toward: "Coney Island-Stillwell Av",
      fromName: "Start", toName: "Destination", departureText: "5:17 PM", arrivalText: "5:17 PM", minutes: 1, stopCount: 1,
    },
  ]);
});
