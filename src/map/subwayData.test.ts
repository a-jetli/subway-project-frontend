import assert from "node:assert/strict";
import test from "node:test";
import type { Complex, Line } from "../api/types.ts";
import { coordinateBounds, routeBounds } from "./subwayData.ts";

const complexes: Complex[] = [{
  complexId: "hub", groupId: "hub", name: "Hub", latitude: 40, longitude: -74, routeIds: ["A"],
  stations: [
    { stationId: "one", name: "One", latitude: 40.1, longitude: -74.1, routeIds: ["A"], northLabel: null, southLabel: null },
    { stationId: "two", name: "Two", latitude: 40.2, longitude: -74.2, routeIds: ["A"], northLabel: null, southLabel: null },
    { stationId: "other", name: "Other", latitude: 41, longitude: -75, routeIds: ["B"], northLabel: null, southLabel: null },
  ],
}];
const lines: Line[] = [{ routeId: "A", paths: [["one", "two"]] }];

test("route fit includes only that line's inner station coordinates", () => {
  assert.deepEqual(routeBounds("A", lines, complexes), {
    west: -74.2, east: -74.1, south: 40.1, north: 40.2,
  });
  assert.equal(routeBounds("missing", lines, complexes), null);
});

test("empty coordinates have no fit and a single station has point bounds", () => {
  assert.equal(coordinateBounds([]), null);
  assert.deepEqual(coordinateBounds([{ latitude: 40, longitude: -74 }]), {
    west: -74, east: -74, south: 40, north: 40,
  });
});
