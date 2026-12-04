import assert from "node:assert/strict";
import { test } from "node:test";
import type { Complex } from "../api/types.ts";
import {
  buildStationOptions,
  matchStationOption,
  submitStationQuery,
} from "./stationSearch.ts";

function makeComplex(complexId: string, name: string, routeIds: string[]): Complex {
  return {
    complexId,
    name,
    latitude: 40.75,
    longitude: -73.99,
    routeIds,
    stations: [],
  };
}

const sampleComplexes: Complex[] = [
  makeComplex("611", "Times Sq-42 St / 42 St-Port Authority Bus Terminal", [
    "1",
    "2",
    "3",
    "7",
    "7X",
    "A",
    "C",
    "E",
    "GS",
    "N",
    "Q",
    "R",
    "W",
  ]),
  makeComplex("164", "23 St", ["1"]),
  makeComplex("228", "23 St", ["6", "6X"]),
  makeComplex("16", "23 St", ["R", "W"]),
];

test("buildStationOptions keeps unique names plain and disambiguates duplicate names", () => {
  const options = buildStationOptions(sampleComplexes);
  const labels = options.map((option) => option.label);
  assert.deepEqual(labels, [
    "23 St (1)",
    "23 St (6)",
    "23 St (R, W)",
    "Times Sq-42 St / 42 St-Port Authority Bus Terminal",
  ]);
});

test("matchStationOption matches a chosen datalist label case-insensitively", () => {
  const options = buildStationOptions(sampleComplexes);
  const match = matchStationOption("  23 st (r, w) ", options);
  assert.equal(match?.complexId, "16");
  assert.equal(matchStationOption("23 St", options), null);
});

test("submitStationQuery resolves exact names, prefixes, and picks the busiest hub on ties", () => {
  const options = buildStationOptions(sampleComplexes);
  assert.equal(submitStationQuery("Times Sq", options)?.complexId, "611");
  assert.equal(submitStationQuery("Port Authority", options)?.complexId, "611");
  assert.equal(submitStationQuery("23 St", options)?.complexId, "16");
  assert.equal(submitStationQuery("   ", options), null);
});
