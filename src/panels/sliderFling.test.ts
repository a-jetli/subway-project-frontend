import test from "node:test";
import assert from "node:assert/strict";
import { flingColumn, flingGlideMs } from "./sliderFling.ts";

const longLine = { firstColumn: 0, lastColumn: 60, stopCount: 61 };

test("a slow release does not fling", () => {
  assert.equal(flingColumn(10, 0.005, longLine), null);
  assert.equal(flingColumn(10, -0.005, longLine), null);
});

test("a fling carries the line further the faster the release", () => {
  const medium = flingColumn(10, 0.03, longLine);
  const fast = flingColumn(10, 0.05, longLine);
  assert.equal(medium, 14.5);
  assert.equal(fast, 17.5);
});

test("a fling backwards moves toward the start of the line", () => {
  assert.equal(flingColumn(10, -0.03, longLine), 5.5);
});

test("the slowest fling still reaches the next stop", () => {
  assert.equal(flingColumn(10, 0.0075, longLine), 11.125);
});

test("a fling travels at most a quarter of the line, between 3 and 10 stops", () => {
  const shortLine = { firstColumn: 0, lastColumn: 7, stopCount: 8 };
  const mediumLine = { firstColumn: 0, lastColumn: 23, stopCount: 24 };
  assert.equal(flingColumn(2, 1, shortLine), 5);
  assert.equal(flingColumn(2, 1, mediumLine), 8);
  assert.equal(flingColumn(2, 1, longLine), 12);
});

test("a fling stops at the end of the line", () => {
  assert.equal(flingColumn(58, 1, longLine), 60);
  assert.equal(flingColumn(1, -1, longLine), 0);
});

test("longer flings glide longer, up to a cap", () => {
  assert.equal(flingGlideMs(1), 305);
  assert.equal(flingGlideMs(-4), 440);
  assert.equal(flingGlideMs(30), 700);
});
