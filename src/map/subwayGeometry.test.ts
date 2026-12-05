import assert from "node:assert/strict";
import test from "node:test";
import { buildLaneGeometry, buildRouteGeometry, geometryPath, nearestRouteAcrossFamilies } from "./subwayGeometry.ts";
import { MITER_LIMIT } from "./trackCurves.ts";
import type { LanePathSegment, RouteLanes } from "./lanes.ts";
import type { TrackBundle } from "./trackBundles.ts";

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
  const geometry = buildLaneGeometry(route([segment("a", "b"), segment("b", "c")]), positions, new Map(), 2);
  assert.deepEqual(geometry[0].points, [{ x: 0, y: 2 }, { x: 10, y: 2 }, { x: 20, y: 2 }]);
  assert.equal(geometryPath(geometry).split("M").length - 1, 1);
});

test("a lane change crosses the station center only at the changed station", () => {
  const [geometry] = buildLaneGeometry(route([segment("a", "b"), segment("b", "c", -1)]), positions, new Map(), 2);
  assert.deepEqual(geometry.points, [{ x: 0, y: 2 }, { x: 10, y: 2 }, { x: 10, y: 0 }, { x: 10, y: -2 }, { x: 20, y: -2 }]);
});

test("a bend joins at the offset line intersection", () => {
  const bent = new Map(positions);
  bent.set("c", { x: 10, y: 10 });
  const turn = segment("b", "c");
  turn.normal = { x: -1, y: 0 };
  const [geometry] = buildLaneGeometry(route([segment("a", "b"), turn]), bent, new Map(), 2);
  assert.deepEqual(geometry.points[1], { x: 8, y: 2 });
});

test("a sharp miter is capped instead of spiking", () => {
  const bent = new Map(positions);
  bent.set("c", { x: 0, y: 1 });
  const turn = segment("b", "c");
  turn.normal = { x: -1, y: -10 };
  const [geometry] = buildLaneGeometry(route([segment("a", "b"), turn]), bent, new Map(), 2);
  const corner = geometry.points[1];
  assert.ok(Math.hypot(corner.x - 10, corner.y) <= 2 * MITER_LIMIT + 0.000001);
});

test("filtering a focus path never connects across a missing segment", () => {
  const extended = new Map(positions);
  extended.set("d", { x: 30, y: 0 });
  const geometry = buildLaneGeometry(route([segment("a", "b"), segment("b", "c"), segment("c", "d")]), extended, new Map(), 2, new Set(["a:b", "c:d"]));
  assert.equal(geometry.length, 2);
});

test("a lane follows its track's curve, shifted to its side", () => {
  const curves = new Map([["a:b", { fromStationId: "a", points: [{ x: 0, y: 0 }, { x: 5, y: -4 }, { x: 10, y: 0 }] }]]);
  const [geometry] = buildLaneGeometry(route([segment("a", "b", 0)]), positions, curves, 2);
  assert.deepEqual(geometry.points, [{ x: 0, y: 0 }, { x: 5, y: -4 }, { x: 10, y: 0 }]);
  const [shifted] = buildLaneGeometry(route([segment("a", "b", 1)]), positions, curves, 2);
  assert.equal(shifted.points.length, 3);
  assert.ok(shifted.points[1].y > -4, "the left lane of an eastbound dip sits above the dip");
});

test("a curve sent backward still draws from the path's own start", () => {
  const curves = new Map([["a:b", { fromStationId: "b", points: [{ x: 10, y: 0 }, { x: 5, y: -4 }, { x: 0, y: 0 }] }]]);
  const [geometry] = buildLaneGeometry(route([segment("a", "b", 0)]), positions, curves, 2);
  assert.deepEqual(geometry.points, [{ x: 0, y: 0 }, { x: 5, y: -4 }, { x: 10, y: 0 }]);
});

test("nearestRouteAcrossFamilies picks the right route on separated bundle lanes in the same family", () => {
  const bundlePositions = new Map([
    ["r30", { x: 0, y: 0 }],
    ["r31", { x: 100, y: 20 }],
    ["d24", { x: 100, y: -20 }],
    ["mid", { x: 100, y: 0 }],
  ]);
  const bundles: TrackBundle[] = [{
    name: "Test flatbush",
    guide: ["r30", "mid"],
    lanes: [
      { stationIds: ["r30", "r31"], route: "N", lane: 2 },
      { stationIds: ["r30", "d24"], route: "Q", lane: -2 },
    ],
  }];
  const yellowRoute: RouteLanes = {
    routeId: "family-N",
    paths: [[segment("r30", "r31", 0)], [segment("r30", "d24", 0)]],
  };
  const routeSegments = new Map([
    ["N", new Set(["r30:r31"])],
    ["Q", new Set(["d24:r30"])],
  ]);
  const candidates = [buildRouteGeometry(yellowRoute, routeSegments, bundlePositions, new Map(), 10, bundles)];
  assert.equal(nearestRouteAcrossFamilies(candidates, { x: 50, y: 20 }), "N");
  assert.equal(nearestRouteAcrossFamilies(candidates, { x: 50, y: -20 }), "Q");
});

test("nearestRouteAcrossFamilies picks the closest family lane regardless of SVG draw order", () => {
  const bundlePositions = new Map([
    ["q01", { x: 0, y: 0 }],
    ["d22", { x: 0, y: -15 }],
    ["r30", { x: 100, y: 0 }],
  ]);
  const bundles: TrackBundle[] = [{
    name: "Test bridge",
    guide: ["q01", "r30"],
    lanes: [
      { stationIds: ["q01", "r30"], route: "N", lane: 0.5 },
      { stationIds: ["d22", "r30"], route: "D", lane: -0.5 },
    ],
  }];
  const candidates = [
    buildRouteGeometry(
      { routeId: "family-B", paths: [[segment("d22", "r30", 0)]] },
      new Map([["B", new Set(["d22:r30"])]]),
      bundlePositions,
      new Map(),
      10,
      bundles,
    ),
    buildRouteGeometry(
      { routeId: "family-N", paths: [[segment("q01", "r30", 0)]] },
      new Map([["N", new Set(["q01:r30"])]]),
      bundlePositions,
      new Map(),
      10,
      bundles,
    ),
  ];
  assert.equal(nearestRouteAcrossFamilies(candidates, { x: 50, y: -5 }), "B");
  assert.equal(nearestRouteAcrossFamilies(candidates, { x: 50, y: 5 }), "N");
});

test("buildRouteGeometry matches buildLaneGeometry and caches offset points for hover lookup", () => {
  const curves = new Map([["a:b", { fromStationId: "a", points: [{ x: 0, y: 0 }, { x: 5, y: -4 }, { x: 10, y: 0 }] }]]);
  const testRoute = route([segment("a", "b", 1), segment("b", "c", -1)]);
  const routeSegments = new Map([
    ["A", new Set(["a:b"])],
    ["C", new Set(["b:c"])],
  ]);
  const built = buildRouteGeometry(testRoute, routeSegments, positions, curves, 2);
  assert.deepEqual(built.lines, buildLaneGeometry(testRoute, positions, curves, 2));
  assert.equal(nearestRouteAcrossFamilies([built], { x: 5, y: -2 }), "A");
  assert.equal(nearestRouteAcrossFamilies([built], { x: 15, y: -2 }), "C");
  assert.equal(nearestRouteAcrossFamilies([], { x: 5, y: 0 }), null);
});
