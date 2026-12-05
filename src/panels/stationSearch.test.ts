import assert from "node:assert/strict";
import { test } from "node:test";
import type { Complex, Place } from "../api/types.ts";
import { buildStationGroups } from "../stationGroups.ts";
import type { StationSearchOption } from "./stationSearch.ts";
import {
  buildStationOptions,
  matchStationOption,
  shortPlaceAddress,
  submitSearchQuery,
  submitStationQuery,
  suggestStations,
} from "./stationSearch.ts";

function makeComplex(
  complexId: string,
  name: string,
  routeIds: string[],
  groupId = complexId,
): Complex {
  return {
    complexId,
    groupId,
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
  makeComplex("164", "34 St-Penn Station", ["A", "C", "E"], "164+318"),
  makeComplex("318", "34 St-Penn Station", ["1", "2", "3"], "164+318"),
  makeComplex("169", "23 St", ["1"]),
  makeComplex("228", "23 St", ["6", "6X"]),
  makeComplex("16", "23 St", ["R", "W"]),
];

const sampleGroups = buildStationGroups(sampleComplexes);

test("buildStationOptions builds one option per group and disambiguates only shared group names", () => {
  const options = buildStationOptions(sampleGroups);
  const labels = options.map((option) => option.label);
  assert.deepEqual(labels, [
    "23 St (1)",
    "23 St (6)",
    "23 St (R, W)",
    "34 St-Penn Station",
    "Times Sq-42 St / 42 St-Port Authority Bus Terminal",
  ]);
  const penn = options.find((option) => option.groupId === "164+318");
  assert.equal(penn?.label, "34 St-Penn Station");
  assert.equal(penn?.routeCount, 6);
  assert.deepEqual(penn?.routeIds, ["A", "C", "E", "1", "2", "3"]);
});

test("buildStationOptions combines a group's lines when another group shares its name", () => {
  const groups = buildStationGroups([
    makeComplex("10", "Canal St", ["A", "C", "E"], "10+20"),
    makeComplex("20", "Canal St", ["1"], "10+20"),
    makeComplex("30", "Canal St", ["6", "6X"], "30"),
  ]);
  const options = buildStationOptions(groups);
  assert.deepEqual(
    options.map((option) => ({ groupId: option.groupId, label: option.label })),
    [
      { groupId: "30", label: "Canal St (6)" },
      { groupId: "10+20", label: "Canal St (A, C, E, 1)" },
    ],
  );
});

test("matchStationOption matches a chosen datalist label case-insensitively", () => {
  const options = buildStationOptions(sampleGroups);
  const match = matchStationOption("  23 st (r, w) ", options);
  assert.equal(match?.groupId, "16");
  assert.equal(matchStationOption("23 St", options), null);
});

test("submitStationQuery resolves exact names, prefixes, and picks the busiest hub on ties", () => {
  const options = buildStationOptions(sampleGroups);
  assert.equal(submitStationQuery("Times Sq", options)?.groupId, "611");
  assert.equal(submitStationQuery("Port Authority", options)?.groupId, "611");
  assert.equal(submitStationQuery("Penn Station", options)?.groupId, "164+318");
  assert.equal(submitStationQuery("23 St", options)?.groupId, "16");
  assert.equal(submitStationQuery("   ", options), null);
});

test("submitSearchQuery keeps station matches ahead of place searches", () => {
  const options = buildStationOptions(sampleGroups);
  for (const query of ["23 st (r, w)", "23 St", "23", "St (R, W)"]) {
    assert.deepEqual(submitSearchQuery(query, options), {
      kind: "station",
      groupId: "16",
      label: "23 St (R, W)",
    });
  }
});

test("submitSearchQuery searches places only for nonblank unmatched text", () => {
  const options = buildStationOptions(sampleGroups);
  assert.deepEqual(submitSearchQuery("  Essex Market  ", options), {
    kind: "place",
    text: "Essex Market",
  });
  assert.deepEqual(submitSearchQuery(" \t\n ", options), { kind: "nothing" });
  assert.deepEqual(submitSearchQuery("", []), { kind: "nothing" });
});

function suggestedLabels(query: string, options: StationSearchOption[], limit = 8): string[] {
  const labels: string[] = [];
  for (const option of suggestStations(query, options, limit)) {
    labels.push(option.label);
  }
  return labels;
}

function makeOption(label: string): StationSearchOption {
  return { groupId: label, label, name: label, routeIds: [], routeCount: 0 };
}

test("suggestStations puts label starts first, then word starts, then other matches", () => {
  const options = [
    makeOption("Canal St"),
    makeOption("Grand Central-42 St"),
    makeOption("Central Park North"),
    makeOption("Central Av"),
    makeOption("Bedford Central"),
    makeOption("Concentral"),
  ];
  assert.deepEqual(suggestedLabels("central", options), [
    "Central Park North",
    "Central Av",
    "Grand Central-42 St",
    "Bedford Central",
    "Concentral",
  ]);
});

test("suggestStations treats a dash, slash, or bracket as a word break", () => {
  const options = [makeOption("Atlantic Av-Barclays Ctr"), makeOption("Court Sq"), makeOption("Bar Cars (X)")];
  assert.deepEqual(suggestedLabels("barclays", options), ["Atlantic Av-Barclays Ctr"]);
  assert.deepEqual(suggestedLabels("x", options), ["Bar Cars (X)"]);
  assert.deepEqual(suggestedLabels("sq", options), ["Court Sq"]);
});

test("suggestStations ignores case and surrounding spaces", () => {
  const options = buildStationOptions(sampleGroups);
  assert.deepEqual(suggestedLabels("  PENN ", options), ["34 St-Penn Station"]);
  assert.deepEqual(suggestedLabels("23 st (r", options), ["23 St (R, W)"]);
});

test("suggestStations returns nothing for an empty or blank query", () => {
  const options = buildStationOptions(sampleGroups);
  assert.deepEqual(suggestStations("", options, 8), []);
  assert.deepEqual(suggestStations(" \t ", options, 8), []);
});

test("suggestStations stops at the limit", () => {
  const options: StationSearchOption[] = [];
  for (let number = 1; number <= 12; number += 1) {
    options.push(makeOption(`Av ${number}`));
  }
  assert.equal(suggestStations("av", options, 8).length, 8);
  assert.deepEqual(suggestedLabels("av", options, 3), ["Av 1", "Av 2", "Av 3"]);
  assert.equal(suggestStations("zzz", options, 8).length, 0);
});

function makePlace(name: string, label: string): Place {
  return { name, label, latitude: 40.72, longitude: -73.99 };
}

test("shortPlaceAddress drops a repeated name and keeps three address parts", () => {
  const place = makePlace(
    "Essex Market",
    "Essex Market, 119 Delancey Street, Lower East Side, Manhattan, New York, United States",
  );
  assert.equal(shortPlaceAddress(place), "119 Delancey Street, Lower East Side, Manhattan");
});

test("shortPlaceAddress preserves a label that does not start with the place name", () => {
  const place = makePlace("Essex Market", "119 Delancey Street, Lower East Side, Manhattan, New York");
  assert.equal(shortPlaceAddress(place), "119 Delancey Street, Lower East Side, Manhattan");
});

test("shortPlaceAddress joins a house number and street before keeping three parts", () => {
  const place = makePlace(
    "Dhamaka",
    "Dhamaka, 119, Delancey Street, Lower East Side, Manhattan, New York",
  );
  assert.equal(shortPlaceAddress(place), "119 Delancey Street, Lower East Side, Manhattan");
  assert.equal(
    shortPlaceAddress(makePlace("Cafe", "Cafe, 45-12, Main Street, Flushing, Queens, New York")),
    "45-12 Main Street, Flushing, Queens",
  );
});

test("shortPlaceAddress skips a joined number and street that repeat the name", () => {
  const place = makePlace("200 Water Street", "200, Water Street, Seaport, Manhattan, New York, United States");
  assert.equal(shortPlaceAddress(place), "Seaport, Manhattan, New York");
});

test("shortPlaceAddress keeps a final house number without a following street", () => {
  assert.equal(shortPlaceAddress(makePlace("Cafe", "Cafe, 119")), "119");
});

test("shortPlaceAddress trims spaces and handles short or empty labels", () => {
  assert.equal(shortPlaceAddress(makePlace("Essex Market", " ESSEX MARKET , , Manhattan ")), "Manhattan");
  assert.equal(shortPlaceAddress(makePlace("Essex Market", "Essex Market")), "");
  assert.equal(shortPlaceAddress(makePlace("Essex Market", "")), "");
});

test("shortPlaceAddress removes a repeated name containing commas", () => {
  const place = makePlace("Market, East", "Market, East, Delancey Street, Manhattan, New York, United States");
  assert.equal(shortPlaceAddress(place), "Delancey Street, Manhattan, New York");
});
