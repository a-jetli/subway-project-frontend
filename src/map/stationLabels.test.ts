import assert from "node:assert/strict";
import test from "node:test";
import { mapLabelName, isLabelVisible, mapStations, nearestStation, placeLabels, junctionComplexIds, visibleComplexes, visibleStations } from "./stationLabels.ts";
import type { MapStation } from "./stationLabels.ts";
import type { Complex } from "../api/types.ts";
import { colorFamilies } from "./families.ts";
import { localPoint } from "./localCoordinates.ts";
import { toWorld } from "./webMercator.ts";

function station(complexId: string, familyCount: number, x = 0): MapStation {
  const majorJunction = familyCount >= 3;
  let sizeClass = 0;
  if (majorJunction) {
    sizeClass = 2;
  } else if (familyCount >= 2) {
    sizeClass = 1;
  }
  return { stationId: complexId, complexId, groupId: complexId, familyCount, majorJunction, sizeClass, mainStation: true, name: "Station", point: { x, y: 0 }, routeIds: ["A"], complexRouteIds: ["A"] };
}

const CITY = 0.025;
const BOROUGH = 0.1;
const STREET = 1;

test("city labels need a major junction, borough zoom adds transfers, street zoom adds all", () => {
  assert.equal(isLabelVisible(station("hub", 3), CITY, null), true);
  assert.equal(isLabelVisible(station("transfer", 2), CITY, null), false);
  assert.equal(isLabelVisible(station("transfer", 2), BOROUGH, null), true);
  assert.equal(isLabelVisible(station("local", 1), BOROUGH, null), false);
  assert.equal(isLabelVisible(station("local", 1), STREET, null), true);
});

test("focus hides every other line's names even at street zoom", () => {
  assert.equal(isLabelVisible(station("hub", 3), STREET, "B"), false);
  assert.equal(isLabelVisible(station("local", 1), CITY, "A"), true);
});

test("another platform of a focused line's complex is not treated as a stop of that line", () => {
  const complex: Complex = {
    complexId: "ts", groupId: "ts", name: "Times Sq", latitude: 40.75, longitude: -73.99, routeIds: ["A", "7"],
    stations: [
      { stationId: "a27", name: "42 St", latitude: 40.757, longitude: -73.99, routeIds: ["A"], northLabel: null, southLabel: null },
      { stationId: "725", name: "Times Sq", latitude: 40.755, longitude: -73.987, routeIds: ["7"], northLabel: null, southLabel: null },
    ],
  };
  const stations = mapStations([complex], new Set());
  const focusedDots = visibleStations(stations, CITY, "A");
  assert.deepEqual(focusedDots.map((item) => item.stationId), ["a27"]);
  const labels = placeLabels(stations, CITY, "A");
  assert.deepEqual(labels.map((label) => label.station.stationId), ["a27"]);
});

test("only a complex's main station carries its label", () => {
  const other = { ...station("hub", 3), stationId: "other", mainStation: false };
  assert.equal(isLabelVisible(other, STREET, null), false);
});

test("the greedy pass keeps the hub first and rejects an overlapping name", () => {
  const labels = placeLabels([station("local", 1), station("hub", 3), station("far", 1, 100000)], STREET, null);
  assert.deepEqual(labels.map((label) => label.station.complexId), ["hub", "far"]);
});

test("zoomed out only major junctions show, as their main station on the line", () => {
  const hub = station("hub", 3);
  const hubOther = { ...hub, stationId: "hub-other", mainStation: false, point: { x: 20, y: 0 } };
  const local = station("local", 1, 50);
  const city = visibleStations([hub, hubOther, local], CITY, null);
  assert.deepEqual(city.map((item) => item.stationId), ["hub"]);
  assert.equal(visibleStations([hub, hubOther, local], BOROUGH, null).length, 3);
});

test("a focused line shows all its stops at any zoom", () => {
  const local = station("local", 1, 50);
  assert.equal(visibleStations([local], CITY, "A").length, 1);
});

test("every visible dot sits at its own station position, never a complex center", () => {
  const complex: Complex = {
    complexId: "c", groupId: "c", name: "Two Stations", latitude: 40.75, longitude: -73.99, routeIds: ["A", "L"],
    stations: [
      { stationId: "s1", name: "One", latitude: 40.74, longitude: -74.0, routeIds: ["A"], northLabel: null, southLabel: null },
      { stationId: "s2", name: "Two", latitude: 40.76, longitude: -73.98, routeIds: ["L"], northLabel: null, southLabel: null },
    ],
  };
  const stations = mapStations([complex], new Set());
  for (const scale of [CITY, BOROUGH, STREET]) {
    for (const visible of visibleStations(stations, scale, "A")) {
      const source = complex.stations.find((item) => item.stationId === visible.stationId)!;
      assert.deepEqual(visible.point, localPoint(toWorld(source)));
    }
  }
});

test("hit testing finds the nearest visible dot inside its screen tolerance", () => {
  const stations = [station("one", 1), station("two", 1, 20)];
  assert.equal(nearestStation(stations, { x: 18, y: 0 }, 2, null)?.complexId, "two");
  assert.equal(nearestStation(stations, { x: 100, y: 0 }, 2, null), null);
});

test("express variants count as their parent when sizing a station", () => {
  const complex: Complex = {
    complexId: "one", groupId: "one", name: "One", latitude: 40.7, longitude: -74, routeIds: ["6", "6X"],
    stations: [{ stationId: "one", name: "One", latitude: 40.7, longitude: -74, routeIds: ["6", "6X"], northLabel: null, southLabel: null }],
  };
  assert.equal(mapStations([complex], new Set())[0].sizeClass, 0);
  assert.equal(mapStations([complex], new Set())[0].familyCount, 1);
});


test("shared trunks are not junctions until the families split", () => {
  const complexes: Complex[] = [];
  for (const id of ["a", "b", "c", "d"]) {
    complexes.push({ complexId: id, groupId: id, name: id, latitude: 40, longitude: -74, routeIds: ["A", "B", "Q"], stations: [{ stationId: id, name: id, latitude: 40, longitude: -74, routeIds: ["A", "B", "Q"], northLabel: null, southLabel: null }] });
  }
  const junctions = junctionComplexIds(colorFamilies([
    { routeId: "A", paths: [["a", "b", "c"]] },
    { routeId: "B", paths: [["a", "b", "d"]] },
    { routeId: "Q", paths: [["a", "b", "c"]] },
  ]), complexes);
  assert.equal(junctions.has("a"), false);
  assert.equal(junctions.has("b"), true);
});

test("visibleComplexes deduplicates inner stations, sorts by name, and puts focused line stations first", () => {
  const first = { ...station("c1", 3), name: "Zeta", routeIds: ["B"] };
  const second = { ...first, stationId: "c1-inner" };
  const third = { ...station("c2", 1), name: "Alpha", routeIds: ["A"] };
  const fourth = { ...station("c3", 3), name: "Beta", routeIds: ["B"] };
  const street = visibleComplexes([first, second, third, fourth], STREET, null);
  assert.deepEqual(street.map((item) => item.complexId), ["c2", "c3", "c1"]);
  const focused = visibleComplexes([first, second, third, fourth], CITY, "A");
  assert.deepEqual(focused.map((item) => item.complexId), ["c2", "c3", "c1"]);
});

test("long joined complex names show only their first station name on the map", () => {
  assert.equal(mapLabelName("Times Sq-42 St / 42 St-Port Authority Bus Terminal"), "Times Sq-42 St");
  assert.equal(mapLabelName("Canal St"), "Canal St");
  assert.equal(mapLabelName("14 St / 6 Av"), "14 St / 6 Av");
});
