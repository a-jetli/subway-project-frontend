import assert from "node:assert/strict";
import test from "node:test";
import type { ColorFamily } from "../map/families.ts";
import type { RouteLanes } from "../map/lanes.ts";
import { advanceMarker, easedEstimate, headingAtStation, laneLookup, spotPastStation } from "./trainPlacement.ts";
import { makeTrain } from "./trainFixtures.ts";
import type { Train } from "../api/types.ts";
import type { PositionEstimate } from "./positionEstimate.ts";

const positions = new Map([
  ["A", { x: 0, y: 0 }],
  ["B", { x: 100, y: 0 }],
  ["C", { x: 200, y: 0 }],
]);

const route: RouteLanes = {
  routeId: "green",
  paths: [[
    { fromStationId: "A", toStationId: "B", stretchId: 1, laneIndex: 1, normal: { x: 0, y: 1 } },
    { fromStationId: "B", toStationId: "C", stretchId: 1, laneIndex: 1, normal: { x: 0, y: 1 } },
  ]],
};

const family: ColorFamily = {
  key: "green",
  color: "#4FD394",
  line: { routeId: "green", paths: [["A", "B", "C"]] },
  routeSegments: new Map([["4", new Set(["A:B", "B:C"])], ["6", new Set(["A:B", "B:C"])]]),
};

const lookup = laneLookup([{ family, route }]);

test("every route of a family finds the family's lanes", () => {
  assert.equal(lookup.get("4"), lookup.get("6"));
  assert.equal(lookup.get("4")?.size, 2);
});

test("the marker eases forward, never back, and starts fresh on a new piece of track", () => {
  const early: PositionEstimate = { kind: "between", fromStationId: "A", toStationId: "B", progress: 0.4 };
  const later: PositionEstimate = { kind: "between", fromStationId: "A", toStationId: "B", progress: 0.8 };
  const corrected: PositionEstimate = { kind: "between", fromStationId: "A", toStationId: "B", progress: 0.2 };
  const first = advanceMarker(undefined, early, 0);
  assert.equal(first.state.distance, 0.4);
  const moved = advanceMarker(first, later, 250);
  assert.ok(moved.state.distance > 0.4 && moved.state.distance < 0.8);
  const held = advanceMarker(moved, corrected, 250);
  assert.equal(held.state.distance, moved.state.distance);
  const next: PositionEstimate = { kind: "between", fromStationId: "B", toStationId: "C", progress: 0.1 };
  assert.equal(advanceMarker(held, next, 250).state.distance, 0.1);
  assert.equal((easedEstimate(later, moved) as { progress: number }).progress, moved.state.distance);
});

function stoppedTrain(stopId: string, nextStopId: string | null, previousStopId: string | null): Train {
  let nextStop: Train["nextStop"] = null;
  if (nextStopId !== null) {
    nextStop = { stopId: nextStopId, stationName: "", complexId: "", time: null, scheduledArrival: null };
  }
  let previousStop: Train["previousStop"] = null;
  if (previousStopId !== null) {
    previousStop = { stopId: previousStopId, stationName: "", complexId: "", scheduledDeparture: "" };
  }
  return makeTrain({ routeId: "4", status: "STOPPED_AT", stopId, previousStop, nextStop });
}

test("a stopped train faces its next stop, or else away from its previous one", () => {
  assert.deepEqual(headingAtStation(stoppedTrain("BN", "CN", null), positions), { x: 1, y: 0 });
  assert.deepEqual(headingAtStation(stoppedTrain("BS", null, "CS"), positions), { x: -1, y: 0 });
  assert.equal(headingAtStation(stoppedTrain("BN", null, null), positions), null);
});

test("a stopped train sits just past its station so the station stays visible", () => {
  assert.deepEqual(spotPastStation({ x: 100, y: 0 }, { x: 1, y: 0 }, 12).point, { x: 112, y: 0 });
  assert.deepEqual(spotPastStation({ x: 100, y: 0 }, null, 12).point, { x: 100, y: 0 });
});
