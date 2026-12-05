import assert from "node:assert/strict";
import { test } from "node:test";
import type { Journey } from "../api/types.ts";
import { tripEndName, tripEndpoint, tripErrorMessage, tripHeadline } from "./tripPlanning.ts";

const DHAMAKA = { name: "Dhamaka", label: "Dhamaka, 119, Delancey Street", latitude: 40.718235, longitude: -73.9880781 };

function journey(departure: string, arrival: string, rides: number): Journey {
  return { departure, arrival, rides, longestWait: null, legs: [] };
}

// 4:58 PM in New York on Friday Dec 4 2026.
const NOW = Date.parse("2026-12-04T21:58:00Z");

test("a station end is its groupId and a place end is lat,lon", () => {
  assert.equal(tripEndpoint({ kind: "station", groupId: "611", name: "Times Sq-42 St" }), "611");
  assert.equal(
    tripEndpoint({ kind: "station", groupId: "164+318", name: "34 St-Penn Station" }),
    "164+318",
  );
  assert.equal(tripEndpoint({ kind: "place", place: DHAMAKA }), "40.718235,-73.9880781");
  assert.equal(tripEndName({ kind: "place", place: DHAMAKA }), "Dhamaka");
});

test("a trip leaving within a minute says leave now", () => {
  const headline = tripHeadline(journey("2026-12-04T21:58:30Z", "2026-12-04T22:19:00Z", 2), NOW);

  assert.equal(headline.arrive, "Arrive 5:19 PM");
  assert.equal(headline.detail, "21 min, 1 change. Leave now.");
});

test("a later trip says when to leave and counts changes, not rides", () => {
  const headline = tripHeadline(journey("2026-12-04T22:10:00Z", "2026-12-04T22:40:00Z", 3), NOW);

  assert.equal(headline.detail, "30 min, 2 changes. Leave at 5:10 PM.");
  assert.equal(tripHeadline(journey("2026-12-04T22:10:00Z", "2026-12-04T22:40:00Z", 1), NOW).detail,
    "30 min, no changes. Leave at 5:10 PM.");
});

test("arriving on the next New York day says tomorrow", () => {
  // 11:50 PM to 12:20 AM New York time.
  const lateNight = Date.parse("2026-12-05T04:45:00Z");
  const headline = tripHeadline(journey("2026-12-05T04:50:00Z", "2026-12-05T05:20:00Z", 1), lateNight);

  assert.equal(headline.arrive, "Arrive 12:20 AM tomorrow");
});

test("the backend's walk refusal becomes rider copy, other reasons pass through", () => {
  assert.equal(tripErrorMessage("from and to are close enough to walk."), "You're close enough to walk.");
  assert.equal(tripErrorMessage("from is outside New York City."), "from is outside New York City.");
  assert.equal(tripErrorMessage(null), "Couldn't plan the trip. Check that the backend is running and try again.");
});
