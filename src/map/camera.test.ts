import test from "node:test";
import assert from "node:assert/strict";
import {
  CITY_BOUNDS,
  MAX_FLING_STEP_MS,
  clampZoom,
  fitBounds,
  flightCamera,
  keepCenterInside,
  screenToWorld,
  stepFling,
  zoomAroundPoint,
} from "./camera.ts";
import { toWorld } from "./webMercator.ts";

const camera = { center: { x: 500, y: 900 }, zoom: 1.2 };
const size = { width: 1200, height: 800 };
const limits = { min: 0.1, max: 6 };

test("zoom around a screen point keeps its world point fixed", () => {
  const point = { x: 135, y: 610 };
  const before = screenToWorld(point, camera, size);
  const zoomed = zoomAroundPoint(camera, point, 3.7, size, limits);
  const after = screenToWorld(point, zoomed, size);
  assert.ok(Math.abs(before.x - after.x) < 1e-10);
  assert.ok(Math.abs(before.y - after.y) < 1e-10);
});

test("zoom clamps to both limits and keeps the clamped anchor fixed", () => {
  assert.equal(clampZoom(0.01, limits), 0.1);
  assert.equal(clampZoom(10, limits), 6);
  const point = { x: 100, y: 200 };
  const zoomed = zoomAroundPoint(camera, point, 100, size, limits);
  assert.equal(zoomed.zoom, 6);
  const before = screenToWorld(point, camera, size);
  const after = screenToWorld(point, zoomed, size);
  assert.ok(Math.abs(before.x - after.x) < 1e-10);
  assert.ok(Math.abs(before.y - after.y) < 1e-10);
});

test("fit bounds puts every corner inside the padded free area", () => {
  const insets = { left: 320, right: 372, top: 20, bottom: 100 };
  const fitted = fitBounds(CITY_BOUNDS, size, insets, 56);
  for (const latitude of [CITY_BOUNDS.north, CITY_BOUNDS.south]) {
    for (const longitude of [CITY_BOUNDS.west, CITY_BOUNDS.east]) {
      const point = toWorld({ latitude, longitude });
      const x = (point.x - fitted.center.x) * fitted.zoom + size.width / 2;
      const y = (point.y - fitted.center.y) * fitted.zoom + size.height / 2;
      assert.ok(x >= insets.left + 56 - 1e-7 && x <= size.width - insets.right - 56 + 1e-7);
      assert.ok(y >= insets.top + 56 - 1e-7 && y <= size.height - insets.bottom - 56 + 1e-7);
    }
  }
});

test("flight has exact endpoints, clamps out-of-range times, and uses cubic easing with logarithmic zoom", () => {
  const end = { center: { x: 900, y: 100 }, zoom: 4.8 };
  assert.deepEqual(flightCamera(camera, end, -1), camera);
  assert.deepEqual(flightCamera(camera, end, 0), camera);
  assert.deepEqual(flightCamera(camera, end, 620), end);
  assert.deepEqual(flightCamera(camera, end, 800), end);
  assert.deepEqual(flightCamera(camera, end, 10, 0), end);
  const halfway = flightCamera(camera, end, 310);
  assert.equal(halfway.center.x, 850);
  assert.ok(Math.abs(halfway.zoom - 1.2 * 4 ** 0.875) < 1e-10);
});

test("fit bounds keeps a small target centered in the free area when zoom is clamped", () => {
  const bounds = { west: -73.98751, east: -73.98749, south: 40.75529, north: 40.75531 };
  const insets = { left: 320, right: 0, top: 0, bottom: 100 };
  const fitted = fitBounds(bounds, size, insets, 56, limits);
  assert.equal(fitted.zoom, limits.max);
  const northWest = toWorld({ latitude: bounds.north, longitude: bounds.west });
  const southEast = toWorld({ latitude: bounds.south, longitude: bounds.east });
  const centerX = (northWest.x + southEast.x) / 2;
  const centerY = (northWest.y + southEast.y) / 2;
  const screenX = (centerX - fitted.center.x) * fitted.zoom + size.width / 2;
  const screenY = (centerY - fitted.center.y) * fitted.zoom + size.height / 2;
  assert.ok(Math.abs(screenX - (size.width + insets.left - insets.right) / 2) < 1e-7);
  assert.ok(Math.abs(screenY - (size.height + insets.top - insets.bottom) / 2) < 1e-7);
});

test("fling decays by 0.94 per 16ms and is independent of frame size", () => {
  const velocity = { x: 1, y: -2 };
  const full = stepFling(camera, velocity, 32);
  const first = stepFling(camera, velocity, 16);
  const second = stepFling(first.camera, first.velocity, 16);
  assert.equal(first.velocity.x, 0.94);
  assert.ok(Math.abs(full.camera.center.x - second.camera.center.x) < 1e-10);
  assert.ok(Math.abs(full.camera.center.y - second.camera.center.y) < 1e-10);
});

test("fling caps slow frames and ignores negative elapsed time", () => {
  const velocity = { x: 1, y: -2 };
  assert.deepEqual(stepFling(camera, velocity, 500), stepFling(camera, velocity, MAX_FLING_STEP_MS));
  assert.deepEqual(stepFling(camera, velocity, -10), { camera, velocity });
});

test("the camera center stays inside the service area", () => {
  const area = { west: -74.28, south: 40.48, east: -73.73, north: 40.93 };
  const northWest = toWorld({ latitude: area.north, longitude: area.west });
  const southEast = toWorld({ latitude: area.south, longitude: area.east });

  const inside = { center: toWorld({ latitude: 40.75, longitude: -73.98 }), zoom: 0.5 };
  assert.deepEqual(keepCenterInside(inside, area), inside);

  const ohio = { center: toWorld({ latitude: 40.0, longitude: -82.9 }), zoom: 0.5 };
  const kept = keepCenterInside(ohio, area);
  assert.equal(kept.center.x, northWest.x);
  assert.equal(kept.center.y, southEast.y);
  assert.equal(kept.zoom, 0.5);
});
