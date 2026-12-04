import assert from "node:assert/strict";
import { test } from "node:test";
import type { Arrival, Direction, TimeSource } from "../api/types.ts";
import { groupArrivals, platformSignLabel } from "./arrivalGroups.ts";

function makeArrival(
  routeId: string,
  direction: Direction,
  directionLabel: string | null,
  headsign: string,
  time: string,
  source: TimeSource,
  tripId: string,
): Arrival {
  return {
    routeId,
    direction,
    directionLabel,
    headsign,
    platformId: `${routeId}01`,
    time,
    source,
    tripId,
    delaySeconds: null,
  };
}

test("platformSignLabel uses directionLabel when present and falls back to headsign", () => {
  assert.equal(platformSignLabel("Uptown", "Van Cortlandt Park-242 St", "NORTH"), "Uptown");
  assert.equal(platformSignLabel(null, "Flushing-Main St", "NORTH"), "toward Flushing-Main St");
  assert.equal(platformSignLabel("  ", "", "SOUTH"), "Southbound");
});

test("groupArrivals groups by route and platform sign, keeps two times, and sorts by soonest", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const arrivals: Arrival[] = [
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:47:00Z", "LIVE", "t1"),
    makeArrival("2", "NORTH", "Uptown", "Wakefield-241 St", "2026-12-04T13:42:00Z", "LIVE", "t2"),
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:44:00Z", "SCHEDULED", "t3"),
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:52:00Z", "UNASSIGNED", "t4"),
  ];

  const result = groupArrivals(arrivals, nowMs);
  assert.equal(result.groups.length, 2);

  assert.equal(result.groups[0].routeId, "2");
  assert.equal(result.groups[0].platformSign, "Uptown");
  assert.equal(result.groups[0].arrivals.length, 1);

  assert.equal(result.groups[1].routeId, "1");
  assert.equal(result.groups[1].platformSign, "Downtown");
  assert.equal(result.groups[1].arrivals.length, 2);
  assert.equal(result.groups[1].arrivals[0].tripId, "t3");
  assert.equal(result.groups[1].arrivals[1].tripId, "t1");

  // t4 was the 3rd arrival and dropped, so unassigned should not be marked as shown.
  assert.deepEqual(result.shownSources, {
    live: true,
    scheduled: true,
    unassigned: false,
  });
});

test("groupArrivals drops trains more than one minute in the past and tracks unassigned", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const arrivals: Arrival[] = [
    makeArrival("N", "NORTH", "Queens", "Astoria", "2026-12-04T13:39:00Z", "LIVE", "old"),
    makeArrival("N", "NORTH", "Queens", "Astoria", "2026-12-04T13:40:30Z", "LIVE", "at-platform"),
    makeArrival("N", "NORTH", "Queens", "Astoria", "2026-12-04T13:49:00Z", "UNASSIGNED", "planned"),
  ];

  const result = groupArrivals(arrivals, nowMs);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].arrivals.length, 2);
  assert.equal(result.groups[0].arrivals[0].tripId, "at-platform");
  assert.equal(result.groups[0].arrivals[1].tripId, "planned");
  assert.deepEqual(result.shownSources, {
    live: true,
    scheduled: false,
    unassigned: true,
  });
});
