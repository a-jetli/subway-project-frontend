import assert from "node:assert/strict";
import test from "node:test";
import type { ColorFamily } from "../map/families.ts";
import type { RouteLanes } from "../map/lanes.ts";
import { curveLookup, distanceToPolyline, pointAlong } from "../map/trackCurves.ts";
import { advanceMarker, easedEstimate, laneLookup, lanePath, spotAtStation, spotPastStation } from "./trainPlacement.ts";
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

test("a stopped train sits just past its station so the station stays visible", () => {
  assert.deepEqual(spotPastStation({ x: 100, y: 0 }, { x: 1, y: 0 }, 12).point, { x: 112, y: 0 });
});

test("an express train stitches the drawn local lanes instead of cutting straight across", () => {
  // L-shaped local track A -> B -> C with a lane offset of +10 (laneIndex 1, gap 10).
  const bentPositions = new Map([
    ["A", { x: 0, y: 0 }],
    ["B", { x: 100, y: 0 }],
    ["C", { x: 100, y: 100 }],
  ]);
  const bentRoute: RouteLanes = {
    routeId: "green",
    paths: [[
      { fromStationId: "A", toStationId: "B", stretchId: 1, laneIndex: 1, normal: { x: 0, y: 1 } },
      { fromStationId: "B", toStationId: "C", stretchId: 1, laneIndex: 1, normal: { x: -1, y: 0 } },
    ]],
  };
  const bentFamily: ColorFamily = {
    key: "green",
    color: "#4FD394",
    line: { routeId: "green", paths: [["A", "B", "C"]] },
    routeSegments: new Map([["4", new Set(["A:B", "B:C"])], ["6", new Set(["A:B", "B:C"])]]),
  };
  const bentLookup = laneLookup([{ family: bentFamily, route: bentRoute }]);
  const curves = curveLookup([
    { stationIds: ["A", "B"], points: [{ x: 0, y: 0 }, { x: 50, y: -20 }, { x: 100, y: 0 }] },
    { stationIds: ["B", "C"], points: [{ x: 100, y: 0 }, { x: 120, y: 50 }, { x: 100, y: 100 }] },
  ]);

  // Express "4" skips B (no direct "A:C" segment or curve); it must follow the stitched local curve and lane offset.
  const path = lanePath("A", "C", "4", bentLookup, bentPositions, curves, 10, []);
  assert.ok(path !== null);
  const midpoint = pointAlong(path, 0.5);
  // Midpoint along the L-curve is near B=(100,0) offset inward by 10, nowhere near the chord midpoint (50,50).
  assert.ok(midpoint.point.x > 80, `expected midpoint near B (x > 80), got x=${midpoint.point.x}`);
  assert.ok(midpoint.point.y < 20, `expected midpoint near B (y < 20), got y=${midpoint.point.y}`);
});

test("a stopped train sits along its curved outgoing lane instead of the straight chord", () => {
  // Station A=(0,0) to B=(100,100) has a 45-degree chord, but the track leaves A heading straight east then turns south.
  const curvedPositions = new Map([
    ["A", { x: 0, y: 0 }],
    ["B", { x: 100, y: 100 }],
  ]);
  const curvedRoute: RouteLanes = {
    routeId: "blue",
    paths: [[
      { fromStationId: "A", toStationId: "B", stretchId: 1, laneIndex: 0, normal: { x: -Math.SQRT1_2, y: Math.SQRT1_2 } },
    ]],
  };
  const curvedFamily: ColorFamily = {
    key: "blue",
    color: "#5EA6FF",
    line: { routeId: "blue", paths: [["A", "B"]] },
    routeSegments: new Map([["A", new Set(["A:B"])]]),
  };
  const curvedLookup = laneLookup([{ family: curvedFamily, route: curvedRoute }]);
  const curves = curveLookup([
    { stationIds: ["A", "B"], points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] },
  ]);

  const train = makeTrain({
    routeId: "A",
    status: "STOPPED_AT",
    stopId: "AN",
    previousStop: { stopId: "AN", stationName: "", complexId: "", scheduledDeparture: "" },
    nextStop: { stopId: "BN", stationName: "", complexId: "", time: null, scheduledArrival: null },
  });
  const lane = lanePath("A", "B", "A", curvedLookup, curvedPositions, curves, 0, []);
  assert.ok(lane !== null);

  const spot = spotAtStation(train, "A", curvedPositions, 20, (from, to) =>
    lanePath(from, to, "A", curvedLookup, curvedPositions, curves, 0, []),
  );
  assert.ok(spot !== null);
  assert.deepEqual(spot.point, { x: 20, y: 0 });
  assert.deepEqual(spot.direction, { x: 1, y: 0 });
  assert.equal(distanceToPolyline(spot.point, lane), 0);

  // At a terminal with only previousStop, the train sits past the end along the incoming curve's tangent.
  const terminalTrain = makeTrain({
    routeId: "A",
    status: "STOPPED_AT",
    stopId: "BN",
    previousStop: { stopId: "AN", stationName: "", complexId: "", scheduledDeparture: "" },
    nextStop: null,
  });
  const terminalSpot = spotAtStation(terminalTrain, "B", curvedPositions, 15, (from, to) =>
    lanePath(from, to, "A", curvedLookup, curvedPositions, curves, 0, []),
  );
  assert.ok(terminalSpot !== null);
  assert.deepEqual(terminalSpot.point, { x: 100, y: 115 });
  assert.deepEqual(terminalSpot.direction, { x: 0, y: 1 });

  // With neither neighbor on the map, the train sits on its station dot.
  const fallbackSpot = spotAtStation(train, "A", curvedPositions, 20, () => null);
  assert.deepEqual(fallbackSpot, { point: { x: 0, y: 0 }, direction: null });
});
