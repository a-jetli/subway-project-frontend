import assert from "node:assert/strict";
import { test } from "node:test";
import { UNKNOWN_LINE_COLOR, expressParentRouteId, lineColor, lineLabel } from "./lineColors.ts";

test("lineColor returns our decided palette for every trunk family", () => {
  assert.equal(lineColor("1"), "#FF7264");
  assert.equal(lineColor("4"), "#4FD394");
  assert.equal(lineColor("7"), "#D08AE0");
  assert.equal(lineColor("A"), "#5EA6FF");
  assert.equal(lineColor("F"), "#FFA052");
  assert.equal(lineColor("G"), "#B2DC50");
  assert.equal(lineColor("J"), "#C48F68");
  assert.equal(lineColor("L"), "#C2BDB5");
  assert.equal(lineColor("Q"), "#F0E65E");
  assert.equal(lineColor("SI"), "#A9A4FF");
});

test("express variants use their parent line color", () => {
  assert.equal(lineColor("6X"), lineColor("6"));
  assert.equal(lineColor("7X"), lineColor("7"));
  assert.equal(lineColor("FX"), lineColor("F"));
  assert.equal(lineColor("5X"), lineColor("5"));
});

test("shuttles and H share the grey shuttle color and display as S", () => {
  for (const shuttleId of ["FS", "GS", "H"]) {
    assert.equal(lineColor(shuttleId), "#C2BDB5");
    assert.equal(lineLabel(shuttleId), "S");
  }
});

test("SI displays as SIR and ordinary routes keep their short name", () => {
  assert.equal(lineLabel("SI"), "SIR");
  assert.equal(lineLabel("6X"), "6X");
  assert.equal(lineLabel("A"), "A");
});

test("expressParentRouteId finds the parent of two-letter express IDs only", () => {
  assert.equal(expressParentRouteId("6X"), "6");
  assert.equal(expressParentRouteId("fx"), "F");
  assert.equal(expressParentRouteId("6"), null);
  assert.equal(expressParentRouteId("X"), null);
  assert.equal(expressParentRouteId("FS"), null);
});

test("unknown route IDs fall back to neutral grey", () => {
  assert.equal(lineColor("T"), UNKNOWN_LINE_COLOR);
  assert.equal(lineColor(""), UNKNOWN_LINE_COLOR);
});
