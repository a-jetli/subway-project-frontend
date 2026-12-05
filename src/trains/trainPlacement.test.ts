import assert from "node:assert/strict";
import test from "node:test";
import type { ColorFamily } from "../map/families.ts";
import type { RouteLanes } from "../map/lanes.ts";
import type { TrackBundle } from "../map/trackBundles.ts";
import { advanceMarker, easedEstimate, headingAtStation, laneLookup, pointOnLane, spotPastStation } from "./trainPlacement.ts";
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

test("a moving train sits in its lane at its progress, either direction of travel", () => {
  const north: PositionEstimate = { kind: "between", fromStationId: "A", toStationId: "B", progress: 0.25 };
  const south: PositionEstimate = { kind: "between", fromStationId: "B", toStationId: "A", progress: 0.75 };
  const northSpot = pointOnLane(north, "4", lookup, positions, new Map(), 3);
  const southSpot = pointOnLane(south, "4", lookup, positions, new Map(), 3);
  assert.deepEqual(northSpot?.point, { x: 25, y: 3 });
  assert.deepEqual(southSpot?.point, { x: 25, y: 3 });
  assert.deepEqual(northSpot?.direction, { x: 1, y: 0 });
  assert.deepEqual(southSpot?.direction, { x: -1, y: 0 });
});

test("a stopped train sits on its station, and an unknown station gives no spot", () => {
  const stopped: PositionEstimate = { kind: "stopped", stationId: "B", progress: 0 };
  assert.deepEqual(pointOnLane(stopped, "4", lookup, positions, new Map(), 3), { point: { x: 100, y: 0 }, direction: null });
  const missing: PositionEstimate = { kind: "unknown", stationId: "H17" };
  assert.equal(pointOnLane(missing, "4", lookup, positions, new Map(), 3), null);
});

test("a stretch with no drawn segment rides the straight line between its stops", () => {
  const express: PositionEstimate = { kind: "between", fromStationId: "A", toStationId: "C", progress: 0.5 };
  assert.deepEqual(pointOnLane(express, "4", lookup, positions, new Map(), 3)?.point, { x: 100, y: 0 });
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
  let nextStop = null;
  if (nextStopId !== null) {
    nextStop = { stopId: nextStopId, stationName: "", complexId: "", time: null, scheduledArrival: null };
  }
  let previousStop = null;
  if (previousStopId !== null) {
    previousStop = { stopId: previousStopId, stationName: "", complexId: "", scheduledDeparture: "" };
  }
  return {
    tripId: "t", routeId: "4", direction: "NORTH", directionLabel: null, headsign: null, assigned: true,
    status: "STOPPED_AT", stopId, stationName: "", complexId: "", positionTime: "", seenInFeedAt: "",
    previousStop, nextStop,
  } as Train;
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

test("a moving train follows the track's curve by distance", () => {
  const curves = new Map([["A:B", { fromStationId: "A", points: [{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 0 }] }]]);
  const halfway: PositionEstimate = { kind: "between", fromStationId: "A", toStationId: "B", progress: 0.5 };
  const spot = pointOnLane(halfway, "4", lookup, positions, curves, 0);
  assert.deepEqual(spot, { point: { x: 50, y: 50 }, direction: { x: 1, y: 0 } });
});

test("a moving train rides the bundled lane path in either direction", () => {
  const bundles: TrackBundle[] = [{
    name: "Test bundle",
    guide: ["A", "B"],
    lanes: [{ stationIds: ["A", "B"], route: "4", lane: -0.5 }],
  }];
  const forward: PositionEstimate = { kind: "between", fromStationId: "A", toStationId: "B", progress: 0.5 };
  const backward: PositionEstimate = { kind: "between", fromStationId: "B", toStationId: "A", progress: 0.5 };
  assert.deepEqual(pointOnLane(forward, "4", lookup, positions, new Map(), 10, bundles), {
    point: { x: 50, y: -5 },
    direction: { x: 1, y: 0 },
  });
  assert.deepEqual(pointOnLane(backward, "5", lookup, positions, new Map(), 10, bundles), {
    point: { x: 50, y: -5 },
    direction: { x: -1, y: 0 },
  });
});
