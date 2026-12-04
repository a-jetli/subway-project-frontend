import test from "node:test";
import assert from "node:assert/strict";
import { fromWorld, toWorld, visibleTiles, TILE_SIZE, WORLD_ZOOM } from "./webMercator.ts";

test("Times Square is in tile 4824, 6157 at z14", () => {
  const point = toWorld({ latitude: 40.7553, longitude: -73.9875 }, 14);
  assert.equal(Math.floor(point.x / TILE_SIZE), 4824);
  assert.equal(Math.floor(point.y / TILE_SIZE), 6157);
});

test("coordinates round trip through world pixels at several zooms", () => {
  for (const zoom of [0, 10, 16, 19]) {
    for (const latitude of [-80, 0, 40.7553, 80]) {
      const coordinates = { latitude, longitude: -73.9875 };
      const result = fromWorld(toWorld(coordinates, zoom), zoom);
      assert.ok(Math.abs(result.latitude - latitude) < 1e-10);
      assert.ok(Math.abs(result.longitude - coordinates.longitude) < 1e-10);
    }
  }
});

test("projection clamps polar latitudes to finite Mercator coordinates", () => {
  const north = fromWorld(toWorld({ latitude: 90, longitude: 0 }));
  assert.ok(Math.abs(north.latitude - 85.05112878) < 1e-8);
});

test("visible tiles cover the view without fetching a border outside it", () => {
  const view = { center: { x: 384, y: 384 }, width: 256, height: 256, zoom: 1 };
  assert.deepEqual(visibleTiles(view, WORLD_ZOOM), [{ z: WORLD_ZOOM, x: 1, y: 1 }]);
  const moved = { ...view, center: { x: 385, y: 385 } };
  assert.equal(visibleTiles(moved, WORLD_ZOOM).length, 4);
});

test("visible tiles never request invalid tile indices", () => {
  const tiles = visibleTiles({ center: { x: 0, y: 0 }, width: 500, height: 500, zoom: 1 / 65536 }, 0);
  assert.deepEqual(tiles, [{ z: 0, x: 0, y: 0 }]);
});
