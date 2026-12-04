import test from "node:test";
import assert from "node:assert/strict";
import { assignLanes } from "./lanes.ts";
import type { LaneLayout, LaneSegment } from "./lanes.ts";
import type { Line } from "../api/types.ts";
import type { Point } from "./webMercator.ts";

function positions(points: Record<string, [number, number]>): Map<string, Point> {
  const result = new Map<string, Point>();
  for (const [stationId, [x, y]] of Object.entries(points)) {
    result.set(stationId, { x, y });
  }
  return result;
}

function segment(layout: LaneLayout, firstId: string, secondId: string): LaneSegment {
  const found = layout.segments.find((candidate) => {
    return candidate.stationIds.includes(firstId) && candidate.stationIds.includes(secondId);
  });
  assert.ok(found, `Missing segment ${firstId} to ${secondId}`);
  return found;
}

test("one route alone gets lane index zero everywhere", () => {
  const layout = assignLanes([{ routeId: "L", paths: [["A", "B", "C"]] }], positions({
    A: [0, 0], B: [0, 10], C: [5, 20],
  }));
  assert.equal(layout.segments.length, 2);
  for (const track of layout.segments) {
    assert.deepEqual(track.lanes, [{ routeId: "L", laneIndex: 0 }]);
    assert.ok(Math.abs(Math.hypot(track.normal.x, track.normal.y) - 1) < 1e-12);
  }
  assert.equal(layout.routes[0].paths.length, 1);
  assert.equal(layout.routes[0].paths[0].length, 2);
});

test("three routes share centered lanes with the left exits on the left", () => {
  const layout = assignLanes([
    { routeId: "left", paths: [["L1", "A", "B", "C", "L2"]] },
    { routeId: "middle", paths: [["A", "B", "C"]] },
    { routeId: "right", paths: [["R1", "A", "B", "C", "R2"]] },
  ], positions({
    A: [0, 0], B: [0, 10], C: [0, 20],
    L1: [-10, -10], L2: [-10, 30], R1: [10, -10], R2: [10, 30],
  }));
  const first = segment(layout, "A", "B");
  const second = segment(layout, "B", "C");
  assert.deepEqual(first.lanes, [
    { routeId: "right", laneIndex: -1 },
    { routeId: "middle", laneIndex: 0 },
    { routeId: "left", laneIndex: 1 },
  ]);
  assert.deepEqual(second.lanes, first.lanes);
  assert.equal(first.stretchId, second.stretchId);
  const leftLane = first.lanes[2];
  assert.ok(leftLane.laneIndex * first.normal.x < 0);
});

test("a route joining left and leaving right keeps its lane until a station", () => {
  const layout = assignLanes([
    { routeId: "crossing", paths: [["L", "A", "B", "C", "R"]] },
    { routeId: "through", paths: [["A", "B", "C"]] },
  ], positions({ A: [0, 0], B: [0, 10], C: [0, 20], L: [-10, -10], R: [10, 30] }));
  const path = layout.routes[0].paths[0];
  assert.deepEqual(path.map((part) => part.laneIndex), [0, -0.5, -0.5, 0]);
  assert.equal(path[1].stretchId, path[2].stretchId);
  for (let index = 1; index < path.length; index += 1) {
    const previous = path[index - 1];
    const current = path[index];
    assert.equal(previous.toStationId, current.fromStationId);
    if (previous.laneIndex !== current.laneIndex) {
      assert.notEqual(previous.stretchId, current.stretchId);
      assert.ok(["A", "C"].includes(current.fromStationId));
    }
  }
});

test("two branches draw every shared trunk segment once", () => {
  const layout = assignLanes([{ routeId: "A", paths: [
    ["A", "B", "C", "D"], ["A", "B", "C", "E"],
  ] }], positions({ A: [0, 0], B: [0, 10], C: [0, 20], D: [-10, 30], E: [10, 30] }));
  assert.equal(layout.segments.length, 4);
  const paths = layout.routes[0].paths;
  assert.equal(paths.length, 2);
  assert.deepEqual(paths[0].map((part) => [part.fromStationId, part.toStationId]), [
    ["A", "B"], ["B", "C"], ["C", "D"],
  ]);
  assert.deepEqual(paths[1].map((part) => [part.fromStationId, part.toStationId]), [["C", "E"]]);
});

test("duplicate segments in the middle split paths without a false connection", () => {
  const layout = assignLanes([{ routeId: "A", paths: [
    ["B", "C"], ["A", "B", "C", "D"], ["D", "C", "B", "A"],
  ] }], positions({ A: [0, 0], B: [0, 10], C: [0, 20], D: [0, 30] }));
  const paths = layout.routes[0].paths;
  assert.equal(paths.length, 3);
  for (const path of paths) assert.equal(path.length, 1);
  assert.deepEqual(paths.map((path) => [path[0].fromStationId, path[0].toStationId]), [
    ["B", "C"], ["A", "B"], ["C", "D"],
  ]);
});

test("lane order is stable across runs and input route order", () => {
  const lines = [
    { routeId: "6", paths: [["A", "B", "C"]] },
    { routeId: "4", paths: [["C", "B", "A"]] },
    { routeId: "5", paths: [["A", "B", "C"]] },
  ];
  const points = positions({ A: [0, 0], B: [0, 10], C: [0, 20] });
  const before = structuredClone({ lines, points });
  const first = assignLanes(lines, points);
  assert.deepEqual(assignLanes(lines, points), first);
  assert.deepEqual(assignLanes([...lines].reverse(), points), first);
  assert.deepEqual({ lines, points }, before);
  assert.deepEqual(segment(first, "A", "B").lanes, [
    { routeId: "4", laneIndex: -1 }, { routeId: "5", laneIndex: 0 }, { routeId: "6", laneIndex: 1 },
  ]);
});

test("normals follow a bent stretch despite station ID order and reversed routes", () => {
  const lines: Line[] = [
    { routeId: "1", paths: [["A", "Z", "B", "C"]] },
    { routeId: "2", paths: [["C", "B", "Z", "A"]] },
  ];
  const layout = assignLanes(lines, positions({ A: [0, 0], Z: [0, 10], B: [5, 20], C: [5, 30] }));
  const path = layout.routes[0].paths[0];
  for (const part of path) {
    assert.ok(part.normal.x < 0);
    assert.equal(part.laneIndex, -0.5);
    assert.equal(part.stretchId, path[0].stretchId);
  }
  for (const part of layout.routes[1].paths[0]) {
    const track = segment(layout, part.fromStationId, part.toStationId);
    assert.deepEqual(part.normal, track.normal);
  }
});

test("local and express alternatives do not join backward into a false stretch", () => {
  const layout = assignLanes([
    { routeId: "4", paths: [["A", "B", "C"], ["A", "C"]] },
    { routeId: "6", paths: [["A", "B", "C"], ["A", "C"]] },
    { routeId: "5", paths: [["B", "C"]] },
  ], positions({ A: [0, 0], B: [0, 10], C: [0, 20] }));
  const local = segment(layout, "A", "B");
  const express = segment(layout, "A", "C");
  assert.notEqual(local.stretchId, express.stretchId);
  assert.equal(local.normal.x, -1);
  assert.equal(express.normal.x, -1);
});

test("a route with two distinct exits averages them once at that stretch end", () => {
  const layout = assignLanes([
    { routeId: "M", paths: [["L", "A", "B", "C"], ["R", "A", "B", "C"], ["R", "A", "B", "C"]] },
    { routeId: "A", paths: [["SL", "A", "B", "C"]] },
    { routeId: "Z", paths: [["SR", "A", "B", "C"]] },
  ], positions({
    A: [0, 0], B: [0, 10], C: [0, 20], L: [-4, -3], R: [-2, 0], SL: [-12, -5], SR: [1, -2],
  }));
  assert.deepEqual(segment(layout, "A", "B").lanes, [
    { routeId: "Z", laneIndex: -1 }, { routeId: "M", laneIndex: 0 }, { routeId: "A", laneIndex: 1 },
  ]);
});

test("a closed loop gets a deterministic traversal and unit normals", () => {
  const lines = [
    { routeId: "2", paths: [["C", "B", "A", "C"]] },
    { routeId: "1", paths: [["A", "B", "C", "A"]] },
  ];
  const points = positions({ A: [0, 0], B: [10, 0], C: [5, 10] });
  const layout = assignLanes(lines, points);
  assert.equal(layout.segments.length, 3);
  assert.deepEqual(assignLanes([...lines].reverse(), points), layout);
  for (const track of layout.segments) {
    assert.equal(track.stretchId, layout.segments[0].stretchId);
    assert.ok(Math.abs(Math.hypot(track.normal.x, track.normal.y) - 1) < 1e-12);
  }
});

test("missing positions and zero-length segments fail instead of producing invalid normals", () => {
  const lines = [{ routeId: "L", paths: [["A", "B"]] }];
  assert.throws(() => assignLanes(lines, positions({ A: [0, 0] })), /Missing map position for station B/);
  assert.throws(() => assignLanes(lines, positions({ A: [0, 0], B: [0, 0] })), /same map position/);
});

test("empty paths and repeated consecutive stations add no segments", () => {
  const layout = assignLanes([{ routeId: "L", paths: [[], ["A"], ["A", "A", "B"]] }], positions({
    A: [0, 0], B: [0, 10],
  }));
  assert.equal(layout.segments.length, 1);
  assert.equal(layout.routes[0].paths.length, 1);
  assert.equal(layout.routes[0].paths[0].length, 1);
});
