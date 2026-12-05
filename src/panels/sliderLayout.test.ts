import test from "node:test";
import assert from "node:assert/strict";
import { nearestOnRoute, neighborStop, routeThrough, sliderLayout, sliderTrainSpot, stopInLane } from "./sliderLayout.ts";
import type { SliderLayout } from "./sliderLayout.ts";

function placement(layout: SliderLayout): string[] {
  const placed: string[] = [];
  for (const stop of layout.stops) {
    placed.push(`${stop.stationId}@${stop.column},${stop.lane}`);
  }
  return placed;
}

test("a branch runs beside the main line from the stop where it splits", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e"], ["a", "b", "x", "y"]] });
  assert.deepEqual(placement(layout), ["a@0,0", "b@1,0", "c@2,0", "d@3,0", "e@4,0", "x@2,-1", "y@3,-1"]);
  assert.equal(layout.columnCount, 5);
});

test("a branch that merges in ends right before the shared stop", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "m", "z"], ["p", "q", "m", "z"]] });
  assert.deepEqual(placement(layout), ["a@0,0", "b@1,0", "c@2,0", "m@3,0", "z@4,0", "p@1,-1", "q@2,-1"]);
});

test("prongs alternate above and below from left to right", () => {
  const paths = [["a", "b", "c", "d", "e", "f", "g"], ["a", "b", "x"], ["a", "b", "c", "d", "e", "y"]];
  const layout = sliderLayout({ routeId: "X", paths });
  const lanes = new Map<string, number>();
  for (const stop of layout.stops) {
    lanes.set(stop.stationId, stop.lane);
  }
  assert.equal(lanes.get("x"), -1);
  assert.equal(lanes.get("y"), 1);
});

test("arrow keys stay on the main line at a fork and follow a branch once on it", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e"], ["a", "b", "x", "y"]] });
  assert.equal(neighborStop(layout, "b", true)?.stationId, "c");
  assert.equal(neighborStop(layout, "x", true)?.stationId, "y");
  assert.equal(neighborStop(layout, "x", false)?.stationId, "b");
  assert.equal(neighborStop(layout, "e", true), null);
});

test("up and down hop to the closest stop in the lane above or below", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e"], ["a", "b", "x", "y"]] });
  assert.equal(stopInLane(layout, 1, -1)?.stationId, "x");
  assert.equal(stopInLane(layout, 3, -1)?.stationId, "y");
  assert.equal(stopInLane(layout, 3, 1), null);
});

test("up and down do nothing when the nearest prong is far along the line", () => {
  const main = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
  const layout = sliderLayout({ routeId: "X", paths: [main, ["a", "b", "c", "d", "e", "f", "g", "x"]] });
  assert.equal(stopInLane(layout, 0, -1), null);
  assert.equal(stopInLane(layout, 6, -1)?.stationId, "x");
});

function routeIds(layout: SliderLayout, stationId: string): string[] {
  const ids: string[] = [];
  for (const stop of routeThrough(layout, stationId)) {
    ids.push(stop.stationId);
  }
  return ids;
}

test("the slider's route keeps to the main line, or follows the prong it starts on", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e"], ["a", "b", "x", "y"]] });
  assert.deepEqual(routeIds(layout, "a"), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(routeIds(layout, "x"), ["a", "b", "x", "y"]);
});

test("a route that detours keeps its gap in columns, and snapping picks the closest stop", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e", "f"], ["a", "b", "x", "f"]] });
  const route = routeThrough(layout, "x");
  const ids: string[] = [];
  for (const stop of route) {
    ids.push(`${stop.stationId}@${stop.column}`);
  }
  assert.deepEqual(ids, ["a@0", "b@1", "x@2", "f@5"]);
  assert.equal(nearestOnRoute(route, 3.4)?.stationId, "x");
  assert.equal(nearestOnRoute(route, 3.6)?.stationId, "f");
});

test("a train between two stops sits that far along, on its direction's side", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e"]] });
  const spot = sliderTrainSpot(layout, { kind: "between", fromStationId: "c", toStationId: "b", progress: 0.25 }, "NORTH");
  assert.deepEqual(spot, { column: 1.75, lane: 0, side: "before", moving: true });
});

test("a stopped train sits on its stop, and an unknown stop places nothing", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e"], ["a", "b", "x", "y"]] });
  const stopped = sliderTrainSpot(layout, { kind: "stopped", stationId: "y", progress: 0 }, "SOUTH");
  assert.deepEqual(stopped, { column: 3, lane: -1, side: "after", moving: false });
  assert.equal(sliderTrainSpot(layout, { kind: "unknown", stationId: "nowhere" }, "SOUTH"), null);
});

test("a train leaving the main line follows the bend into its prong", () => {
  const layout = sliderLayout({ routeId: "X", paths: [["a", "b", "c", "d", "e"], ["a", "b", "x", "y"]] });
  const halfway = sliderTrainSpot(layout, { kind: "between", fromStationId: "b", toStationId: "x", progress: 0.5 }, "SOUTH");
  assert.deepEqual(halfway, { column: 1.5, lane: -0.5, side: "after", moving: true });
  const onProng = sliderTrainSpot(layout, { kind: "between", fromStationId: "x", toStationId: "y", progress: 0.5 }, "SOUTH");
  assert.equal(onProng?.lane, -1);
});
