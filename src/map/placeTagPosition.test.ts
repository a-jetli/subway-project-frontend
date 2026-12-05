import assert from "node:assert/strict";
import { test } from "node:test";
import { PLACE_TAG_WIDTH, placeTagOffset } from "./placeTagPosition.ts";

test("a centered 390px phone sign sits below its pin without covering it", () => {
  const offset = placeTagOffset(195, 1, 0, 390);
  assert.deepEqual(offset, { x: -110, y: 8 });
  assert.ok(offset.y > 1, "the sign clears the pin tip and its 1px stroke");
  assert.ok(195 + offset.x >= 8);
  assert.ok(195 + offset.x + PLACE_TAG_WIDTH <= 382);
});

test("a place sign stays right of its pin when it fits", () => {
  assert.deepEqual(placeTagOffset(100, 1, 0, 800), { x: 14, y: -34 });
});

test("a place sign flips left before it crosses the right map edge", () => {
  assert.deepEqual(placeTagOffset(600, 1, 0, 800), { x: -234, y: -34 });
  assert.deepEqual(placeTagOffset(558, 1, 0, 800), { x: 14, y: -34 });
  assert.deepEqual(placeTagOffset(559, 1, 0, 800), { x: -234, y: -34 });
});

test("flipping includes camera scaling between React zoom updates", () => {
  assert.deepEqual(placeTagOffset(550, 1, 0, 800), { x: 14, y: -34 });
  assert.deepEqual(placeTagOffset(550, 1.1, 0, 800), { x: -234, y: -34 });
});

test("a phone sign goes below when the right side misses by 2px", () => {
  assert.deepEqual(placeTagOffset(150, 1, 0, 390), { x: -110, y: 8 });
});

test("a phone sign flips left when the pin is near the right edge", () => {
  assert.deepEqual(placeTagOffset(360, 1, 0, 390), { x: -234, y: -34 });
});

test("a centered 375px phone sign also goes below", () => {
  assert.deepEqual(placeTagOffset(187.5, 1, 0, 375), { x: -110, y: 8 });
});

test("a sign below the pin clamps to both map edges in screen pixels", () => {
  const screenScale = 1.5;
  const leftOffset = placeTagOffset(170, screenScale, 100, 490);
  const rightOffset = placeTagOffset(420, screenScale, 100, 490);
  assert.equal(leftOffset.y, 8);
  assert.equal(rightOffset.y, 8);
  assert.ok(Math.abs(170 + leftOffset.x * screenScale - 108) < 0.000001);
  const rightEdge = 420 + (rightOffset.x + PLACE_TAG_WIDTH) * screenScale;
  assert.ok(Math.abs(rightEdge - 482) < 0.000001);
});
