import assert from "node:assert/strict";
import { test } from "node:test";
import type { Complex, Line, Route, Train } from "../api/types.ts";
import { makeTrain } from "../trains/trainFixtures.ts";
import {
  buildLineRows,
  buildStationNameMap,
  collapseExpressRows,
  countAssignedTrainsByRoute,
  formatRunningTrains,
  isCollapsedLineFocused,
  lineEndpointsLabel,
} from "./lineSummary.ts";

function makeComplex(complexId: string, stationId: string, name: string, latitude: number, longitude: number): Complex {
  const station = { stationId, name, latitude, longitude, routeIds: ["L"], northLabel: null, southLabel: null };
  return { complexId, groupId: complexId, name, latitude, longitude, routeIds: ["L"], stations: [station] };
}

const sampleComplexes: Complex[] = [
  makeComplex("c1", "L01", "8 Av", 40.739777, -74.002578),
  makeComplex("c2", "L29", "Canarsie-Rockaway Pkwy", 40.646108, -73.90185),
];

const routeL: Route = {
  routeId: "L",
  shortName: "L",
  longName: "14 St-Canarsie Local",
  color: "A7A9AC",
  textColor: "FFFFFF",
};

test("lineEndpointsLabel picks first and last station of the longest path", () => {
  const stationNames = buildStationNameMap(sampleComplexes);
  const lineL: Line = {
    routeId: "L",
    paths: [
      ["L01", "L06"],
      ["L01", "L06", "L29"],
    ],
  };

  assert.equal(lineEndpointsLabel(routeL, lineL, stationNames), "8 Av to Canarsie-Rockaway Pkwy");
});

test("lineEndpointsLabel falls back to route longName when lines data is missing", () => {
  const stationNames = buildStationNameMap(sampleComplexes);
  assert.equal(lineEndpointsLabel(routeL, undefined, stationNames), "14 St-Canarsie Local");
});

test("countAssignedTrainsByRoute skips unassigned trips", () => {
  const trains = [
    makeTrain({ tripId: "t1", routeId: "L", assigned: true }),
    makeTrain({ tripId: "t2", routeId: "L", assigned: true }),
    makeTrain({ tripId: "t3", routeId: "L", assigned: false }),
    makeTrain({ tripId: "t4", routeId: "1", assigned: true }),
  ];

  const counts = countAssignedTrainsByRoute(trains);
  assert.equal(counts.get("L"), 2);
  assert.equal(counts.get("1"), 1);
});

test("formatRunningTrains handles loading, zero, singular, and plural", () => {
  assert.equal(formatRunningTrains(0, false), "Checking live trains...");
  assert.equal(formatRunningTrains(0, true), "No trains running now");
  assert.equal(formatRunningTrains(1, true), "1 train running");
  assert.equal(formatRunningTrains(8, true), "8 trains running");
});

test("buildLineRows combines routes, lines, stations, and assigned train counts", () => {
  const lines: Line[] = [{ routeId: "L", paths: [["L01", "L29"]] }];
  const trains: Train[] = [
    makeTrain({ tripId: "t1", routeId: "L", assigned: true }),
    makeTrain({ tripId: "t2", routeId: "L", assigned: false }),
  ];

  const rows = buildLineRows([routeL], lines, sampleComplexes, trains, true);
  assert.deepEqual(rows, [
    {
      routeId: "L",
      shortName: "L",
      endpoints: "8 Av to Canarsie-Rockaway Pkwy",
      statusText: "1 train running",
      runningCount: 1,
    },
  ]);
});

test("collapseExpressRows folds 6X, 7X, and FX into their parent line", () => {
  const rows = ["6", "6X", "7", "7X", "F", "FX", "A"].map((routeId) => ({
    routeId,
    shortName: routeId,
    endpoints: "",
    statusText: "",
    runningCount: 0,
  }));

  const collapsed = collapseExpressRows(rows);
  assert.deepEqual(
    collapsed.map((item) => item.routeId),
    ["6", "7", "F", "A"],
  );
  assert.equal(isCollapsedLineFocused(collapsed[0], "6X"), true);
  assert.equal(isCollapsedLineFocused(collapsed[0], "6"), true);
  assert.equal(isCollapsedLineFocused(collapsed[0], "7"), false);
});
