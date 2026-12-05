import assert from "node:assert/strict";
import test from "node:test";
import { TRACK_BUNDLES, bundledSegment, findBundledLane } from "./trackBundles.ts";
import type { TrackBundle } from "./trackBundles.ts";
import { curveLookup } from "./trackCurves.ts";

const positions = new Map([
  ["g1", { x: 0, y: 0 }],
  ["g2", { x: 100, y: 0 }],
  ["g3", { x: 200, y: 0 }],
  ["sideStart", { x: 0, y: 12 }],
  ["sideEnd", { x: 160, y: -15 }],
]);

const testBundles: TrackBundle[] = [
  {
    name: "Test corridor",
    guide: ["g1", "g2", "g3"],
    lanes: [
      { stationIds: ["g1", "g2"], route: "2", lane: -0.5 },
      { stationIds: ["g2", "g3"], route: "2", lane: -0.5 },
      { stationIds: ["sideStart", "g3"], route: "4", lane: 0.5 },
      { stationIds: ["g1", "sideEnd"], route: "G", lane: -1 },
      { stationIds: ["g1", "g3"], route: "N", lane: 2.5 },
      { stationIds: ["g1", "g3"], route: "D", lane: 1.5 },
    ],
  },
];

test("unbundled segments return null and keep their real curve", () => {
  assert.equal(bundledSegment("g1", "g2", "A", positions, new Map(), 10, testBundles), null);
  assert.equal(bundledSegment("g1", "missing", "2", positions, new Map(), 10, testBundles), null);
});

test("family keys and member routes match the same bundle lane in either direction", () => {
  assert.equal(findBundledLane("g1", "g3", "family-N", testBundles)?.lane.lane, 2.5);
  assert.equal(findBundledLane("g3", "g1", "R", testBundles)?.lane.lane, 2.5);
  assert.equal(findBundledLane("g1", "g3", "D", testBundles)?.lane.lane, 1.5);
});

test("bundled lane spacing scales with gap at draw time", () => {
  const small = bundledSegment("g1", "g2", "2", positions, new Map(), 4, testBundles)!;
  const large = bundledSegment("g1", "g2", "2", positions, new Map(), 10, testBundles)!;
  assert.deepEqual(small.points, [{ x: 0, y: -2 }, { x: 100, y: -2 }]);
  assert.deepEqual(large.points, [{ x: 0, y: -5 }, { x: 100, y: -5 }]);
});

test("reversing travel direction stays on the same physical lane and flips signed offset", () => {
  const forward = bundledSegment("g1", "g2", "2", positions, new Map(), 6, testBundles)!;
  const backward = bundledSegment("g2", "g1", "2", positions, new Map(), 6, testBundles)!;
  assert.deepEqual(backward.points, [...forward.points].reverse());
  assert.equal(forward.startOffset, -3);
  assert.equal(backward.startOffset, 3);
});

test("an off-guide station connects smoothly to its dot without overshooting past its projection", () => {
  const green = bundledSegment("sideStart", "g3", "4", positions, new Map(), 8, testBundles)!;
  assert.deepEqual(green.points[0], positions.get("sideStart"));
  assert.equal(green.startOffset, 0);
  assert.equal(green.endOffset, 4);
  assert.deepEqual(green.points[green.points.length - 1], { x: 200, y: 4 });

  const lime = bundledSegment("g1", "sideEnd", "G", positions, new Map(), 8, testBundles)!;
  assert.deepEqual(lime.points[0], positions.get("g1"));
  assert.deepEqual(lime.points[lime.points.length - 1], positions.get("sideEnd"));
  for (const point of lime.points) {
    assert.ok(point.x <= 160 + 0.001, "G lane stops at its station projection instead of overshooting to g3");
  }
});

test("outer lanes fanning out of the same station dot separate at distinct angles", () => {
  const yellow = bundledSegment("g1", "g3", "N", positions, new Map(), 10, testBundles)!;
  const orange = bundledSegment("g1", "g3", "D", positions, new Map(), 10, testBundles)!;
  assert.deepEqual(yellow.points[0], { x: 0, y: 0 });
  assert.deepEqual(orange.points[0], { x: 0, y: 0 });
  const yellowSlope = yellow.points[1].y / yellow.points[1].x;
  const orangeSlope = orange.points[1].y / orange.points[1].x;
  assert.ok(yellowSlope > orangeSlope, "outer lane fans out steeper than inner lane instead of overlapping");
  assert.equal(yellow.points[1].y, 25);
  assert.equal(orange.points[1].y, 15);
});

test("a multi-segment guide follows the real track curves", () => {
  const curves = curveLookup([
    { stationIds: ["g1", "g2"], points: [{ x: 0, y: 0 }, { x: 50, y: -20 }, { x: 100, y: 0 }] },
  ]);
  const red = bundledSegment("g1", "g2", "2", positions, curves, 4, testBundles)!;
  assert.equal(red.points.length, 3);
  assert.ok(red.points[1].y < -20, "lane -0.5 sits above the arched guide curve");
});

test("registered track bundles have valid guides and lanes", () => {
  assert.equal(TRACK_BUNDLES.length, 7);
  for (const bundle of TRACK_BUNDLES) {
    assert.ok(bundle.name.length > 0);
    assert.ok(bundle.guide.length >= 2);
    assert.ok(bundle.lanes.length >= 2);
  }
});
