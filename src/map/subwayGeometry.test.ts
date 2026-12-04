import assert from "node:assert/strict";
import test from "node:test";
import { buildLaneGeometry, geometryPath, MITER_LIMIT } from "./subwayGeometry.ts";
import type { LanePathSegment, RouteLanes } from "./lanes.ts";

function segment(from: string, to: string, laneIndex = 1): LanePathSegment {
  return { fromStationId: from, toStationId: to, stretchId: 0, laneIndex, normal: { x: 0, y: 1 } };
}
const positions = new Map([
  ["a", { x: 0, y: 0 }], ["b", { x: 10, y: 0 }], ["c", { x: 20, y: 0 }],
]);
function route(segments: LanePathSegment[]): RouteLanes {
  return { routeId: "A", paths: [segments] };
}

test("a straight lane stays offset through its middle station in one polyline", () => {
  const geometry = buildLaneGeometry(route([segment("a", "b"), segment("b", "c")]), positions, 2);
  assert.deepEqual(geometry[0].points, [{ x: 0, y: 2 }, { x: 10, y: 2 }, { x: 20, y: 2 }]);
  assert.equal(geometryPath(geometry).split("M").length - 1, 1);
});

test("a lane change crosses the station center only at the changed station", () => {
  const [geometry] = buildLaneGeometry(route([segment("a", "b"), segment("b", "c", -1)]), positions, 2);
  assert.deepEqual(geometry.points, [{ x: 0, y: 2 }, { x: 10, y: 2 }, { x: 10, y: 0 }, { x: 10, y: -2 }, { x: 20, y: -2 }]);
});

test("a bend joins at the offset line intersection", () => {
  const bent = new Map(positions);
  bent.set("c", { x: 10, y: 10 });
  const turn = segment("b", "c");
  turn.normal = { x: -1, y: 0 };
  const [geometry] = buildLaneGeometry(route([segment("a", "b"), turn]), bent, 2);
  assert.deepEqual(geometry.points[1], { x: 8, y: 2 });
});

test("a sharp miter is capped instead of spiking", () => {
  const bent = new Map(positions);
  bent.set("c", { x: 0, y: 1 });
  const turn = segment("b", "c");
  turn.normal = { x: -1, y: -10 };
  const [geometry] = buildLaneGeometry(route([segment("a", "b"), turn]), bent, 2);
  const corner = geometry.points[1];
  assert.ok(Math.hypot(corner.x - 10, corner.y) <= 2 * MITER_LIMIT + 0.000001);
});

test("filtering a focus path never connects across a missing segment", () => {
  const extended = new Map(positions);
  extended.set("d", { x: 30, y: 0 });
  const geometry = buildLaneGeometry(route([segment("a", "b"), segment("b", "c"), segment("c", "d")]), extended, 2, new Set(["a:b", "c:d"]));
  assert.equal(geometry.length, 2);
});
