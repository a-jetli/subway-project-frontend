import assert from "node:assert/strict";
import { test } from "node:test";
import { tripGeometry } from "./tripGeometry.ts";
import { localPoint } from "./localCoordinates.ts";
import { toWorld } from "./webMercator.ts";

const START = { latitude: 40.7, longitude: -74 };
const MIDDLE = { latitude: 40.72, longitude: -73.98 };
const END = { latitude: 40.73, longitude: -73.99 };

test("trip paths use local map coordinates and keep ride and walk segments separate", () => {
  const geometry = tripGeometry([
    { kind: "walk", points: [START, MIDDLE] },
    { kind: "ride", routeId: "F", points: [MIDDLE, START, END] },
  ]);
  const middle = localPoint(toWorld(MIDDLE));
  const end = localPoint(toWorld(END));
  const middleText = `${middle.x.toFixed(2)} ${middle.y.toFixed(2)}`;
  const endText = `${end.x.toFixed(2)} ${end.y.toFixed(2)}`;

  assert.deepEqual(geometry.paths, [
    { kind: "walk", path: `M 0.00 0.00 L ${middleText}` },
    { kind: "ride", path: `M ${middleText} L 0.00 0.00 L ${endText}` },
  ]);
  assert.deepEqual(geometry.rideEndpoints, [middle, end]);
});

test("each ride marks boarding and exit, including both sides of a transfer", () => {
  const geometry = tripGeometry([
    { kind: "ride", routeId: "F", points: [START, MIDDLE] },
    { kind: "ride", routeId: "B", points: [MIDDLE, END] },
  ]);

  assert.deepEqual(geometry.rideEndpoints, [
    localPoint(toWorld(START)), localPoint(toWorld(MIDDLE)),
    localPoint(toWorld(MIDDLE)), localPoint(toWorld(END)),
  ]);
});

test("missing geometry draws nothing", () => {
  const empty = { paths: [], rideEndpoints: [] };
  assert.deepEqual(tripGeometry([]), empty);
  assert.deepEqual(tripGeometry([
    { kind: "ride", routeId: "F", points: [] },
    { kind: "walk", points: [START] },
  ]), empty);
});

test("a zero-distance walk has finite geometry and no ride dots", () => {
  const geometry = tripGeometry([{ kind: "walk", points: [START, START] }]);
  assert.deepEqual(geometry.paths, [{ kind: "walk", path: "M 0.00 0.00 L 0.00 0.00" }]);
  assert.deepEqual(geometry.rideEndpoints, []);
});
