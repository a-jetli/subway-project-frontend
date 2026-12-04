import assert from "node:assert/strict";
import test from "node:test";
import {
  CITY_SCALE,
  DOT_TO_LINE,
  FOCUS_MULTIPLIER,
  MAX_LINE_WIDTH,
  MIN_LINE_WIDTH,
  STREET_SCALE,
  mapSizes,
  stepScale,
  zoomPercent,
  zoomStep,
} from "./mapSizes.ts";
import { localPoint, MAP_ORIGIN } from "./localCoordinates.ts";
import { easeOutCubic, progress } from "./animation.ts";

test("line width stays between its caps across the whole zoom range", () => {
  assert.equal(mapSizes(CITY_SCALE / 10).lineWidth, MIN_LINE_WIDTH);
  assert.equal(mapSizes(STREET_SCALE * 10).lineWidth, MAX_LINE_WIDTH);
  const middle = mapSizes(Math.sqrt(CITY_SCALE * STREET_SCALE)).lineWidth;
  assert.ok(Math.abs(middle - (MIN_LINE_WIDTH + MAX_LINE_WIDTH) / 2) < 0.000001);
});

test("dots are a fixed multiple of the line width at every zoom", () => {
  for (const scale of [0.01, 0.05, 0.2, 1, 5]) {
    const sizes = mapSizes(scale);
    for (let index = 0; index < DOT_TO_LINE.length; index += 1) {
      assert.ok(Math.abs(sizes.dotRadii[index] - sizes.lineWidth * DOT_TO_LINE[index]) < 0.000001);
    }
  }
});

test("focus grows the line and its dots together without moving its lane", () => {
  const normal = mapSizes(0.1);
  const focused = mapSizes(0.1, true);
  assert.ok(Math.abs(focused.lineWidth - normal.lineWidth * FOCUS_MULTIPLIER) < 0.000001);
  assert.ok(Math.abs(focused.dotRadii[2] - normal.dotRadii[2] * FOCUS_MULTIPLIER) < 0.000001);
  assert.equal(focused.laneGap, normal.laneGap);
});

test("lanes braid when zoomed out and sit a casing apart when zoomed in", () => {
  const city = mapSizes(CITY_SCALE);
  const borough = mapSizes(0.2);
  assert.ok(city.laneGap < city.lineWidth);
  assert.ok(Math.abs(borough.laneGap - borough.casingWidth) < 0.000001);
});

test("zoom percent runs from 0 at the city view to 1 at street level", () => {
  assert.equal(zoomPercent(CITY_SCALE), 0);
  assert.equal(zoomPercent(STREET_SCALE), 1);
});

test("zoom steps are quarter doublings and round-trip to a nearby scale", () => {
  assert.equal(zoomStep(1), 0);
  assert.equal(zoomStep(2), 4);
  assert.equal(stepScale(zoomStep(0.05)), 2 ** (zoomStep(0.05) / 4));
  const ratio = 0.05 / stepScale(zoomStep(0.05));
  assert.ok(ratio > 2 ** (-1 / 8) - 0.000001 && ratio < 2 ** (1 / 8) + 0.000001);
});

test("localPoint numerically removes the origin before SVG serialization", () => {
  assert.deepEqual(localPoint({ x: MAP_ORIGIN.x + 3.25, y: MAP_ORIGIN.y - 7.5 }), { x: 3.25, y: -7.5 });
});

test("animation progress and easing clamp with exact endpoints", () => {
  assert.equal(progress(-1, 620), 0);
  assert.equal(progress(800, 620), 1);
  assert.equal(progress(10, 0), 1);
  assert.equal(easeOutCubic(0.5), 0.875);
});
