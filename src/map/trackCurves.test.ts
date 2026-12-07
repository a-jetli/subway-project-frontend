import assert from "node:assert/strict";
import test from "node:test";
import { curveBetween, curveLookup, distanceToPolyline, offsetPolyline, pointAlong, pointAtDistance, trackPoints } from "./trackCurves.ts";

const positions = new Map([
  ["a", { x: 0, y: 0 }],
  ["b", { x: 10, y: 10 }],
  ["c", { x: 30, y: 0 }],
]);
const curves = curveLookup([{ stationIds: ["a", "b"], points: [{ x: 0.2, y: 0.1 }, { x: 10, y: 0 }, { x: 9.9, y: 10.1 }] }]);

test("a curve runs in travel order whichever way it was sent", () => {
  assert.deepEqual(curveBetween("a", "b", curves), [{ x: 0.2, y: 0.1 }, { x: 10, y: 0 }, { x: 9.9, y: 10.1 }]);
  assert.deepEqual(curveBetween("b", "a", curves), [{ x: 9.9, y: 10.1 }, { x: 10, y: 0 }, { x: 0.2, y: 0.1 }]);
  assert.equal(curveBetween("b", "c", curves), null);
});

test("track points pin the curve's ends to the station dots and fall back to a straight line", () => {
  assert.deepEqual(trackPoints("a", "b", curves, positions), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
  assert.deepEqual(trackPoints("b", "c", curves, positions), [{ x: 10, y: 10 }, { x: 30, y: 0 }]);
  assert.equal(trackPoints("a", "missing", curves, positions), null);
});

test("an offset path stays the lane width away from both edges of a right-angle bend", () => {
  const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
  const offset = offsetPolyline(path, 1);
  assert.deepEqual(offset[0], { x: 0, y: 1 });
  assert.ok(Math.abs(offset[1].x - 9) < 1e-9 && Math.abs(offset[1].y - 1) < 1e-9);
  assert.ok(Math.abs(offset[2].x - 9) < 1e-9 && Math.abs(offset[2].y - 10) < 1e-9);
});

test("a hairpin's offset corner is capped instead of shooting off", () => {
  const offset = offsetPolyline([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0.01 }], 1);
  assert.ok(Math.hypot(offset[1].x - 10, offset[1].y) <= 2 + 1e-9);
});

test("repeated points don't break the offset", () => {
  const offset = offsetPolyline([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }], 2);
  assert.deepEqual(offset, [{ x: 0, y: 2 }, { x: 10, y: 2 }]);
});

test("a point along the path goes by length, not by point count", () => {
  const path = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 10, y: 0 }];
  const middle = pointAlong(path, 0.5);
  assert.deepEqual(middle.point, { x: 5, y: 0 });
  assert.deepEqual(middle.direction, { x: 1, y: 0 });
  assert.deepEqual(pointAlong(path, 1).point, { x: 10, y: 0 });
  assert.deepEqual(pointAlong(path, -1).point, { x: 0, y: 0 });
});

test("distance to a path is to its nearest edge", () => {
  const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
  assert.equal(distanceToPolyline({ x: 12, y: 5 }, path), 2);
  assert.equal(distanceToPolyline({ x: 5, y: -3 }, path), 3);
});

test("pointAtDistance walks a given length along a bent path and clamps to the ends", () => {
  const path = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }];
  const firstLeg = pointAtDistance(path, 4);
  assert.deepEqual(firstLeg.point, { x: 4, y: 0 });
  assert.deepEqual(firstLeg.direction, { x: 1, y: 0 });

  const secondLeg = pointAtDistance(path, 15);
  assert.deepEqual(secondLeg.point, { x: 10, y: 5 });
  assert.deepEqual(secondLeg.direction, { x: 0, y: 1 });

  assert.deepEqual(pointAtDistance(path, -5).point, { x: 0, y: 0 });
  assert.deepEqual(pointAtDistance(path, 999).point, { x: 10, y: 20 });
});
