import assert from "node:assert/strict";
import { test } from "node:test";
import type { Complex, Line, Route, Train } from "../api/types.ts";
import {
  buildLineRows,
  buildStationNameMap,
  collapseExpressRows,
  countAssignedTrainsByRoute,
  formatRunningTrains,
  isCollapsedLineFocused,
  lineEndpointsLabel,
} from "./lineSummary.ts";

const sampleComplexes: Complex[] = [
  {
    complexId: "c1",
    groupId: "c1",
    name: "8 Av",
    latitude: 40.739777,
    longitude: -74.002578,
    routeIds: ["L"],
    stations: [
      {
        stationId: "L01",
        name: "8 Av",
        latitude: 40.739777,
        longitude: -74.002578,
        routeIds: ["L"],
        northLabel: null,
        southLabel: "Brooklyn",
      },
    ],
  },
  {
    complexId: "c2",
    groupId: "c2",
    name: "Canarsie-Rockaway Pkwy",
    latitude: 40.646108,
    longitude: -73.90185,
    routeIds: ["L"],
    stations: [
      {
        stationId: "L29",
        name: "Canarsie-Rockaway Pkwy",
        latitude: 40.646108,
        longitude: -73.90185,
        routeIds: ["L"],
        northLabel: "Manhattan",
        southLabel: null,
      },
    ],
  },
];

const routeL: Route = {
  routeId: "L",
  shortName: "L",
  longName: "14 St-Canarsie Local",
  color: "A7A9AC",
  textColor: "FFFFFF",
};

function makeTrain(tripId: string, routeId: string, assigned: boolean): Train {
  return {
    tripId,
    routeId,
    direction: "NORTH",
    directionLabel: "Manhattan",
    headsign: "8 Av",
    assigned,
    status: "IN_TRANSIT_TO",
    stopId: "L06N",
    stationName: "1 Av",
    complexId: "119",
    positionTime: "2026-12-04T07:03:45Z",
    seenInFeedAt: "2026-12-04T07:03:55Z",
    previousStop: null,
    nextStop: null,
  };
}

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
    makeTrain("t1", "L", true),
    makeTrain("t2", "L", true),
    makeTrain("t3", "L", false),
    makeTrain("t4", "1", true),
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
  const trains: Train[] = [makeTrain("t1", "L", true), makeTrain("t2", "L", false)];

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
