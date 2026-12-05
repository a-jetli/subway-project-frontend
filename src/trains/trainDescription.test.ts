import test from "node:test";
import assert from "node:assert/strict";
import type { Train } from "../api/types.ts";
import { lastReportText, placementText, reportTimeText, trainDirectionText, trainHeading } from "./trainDescription.ts";

const nowMs = Date.parse("2026-12-04T17:00:00Z");

function train(overrides: Partial<Train>): Train {
  return {
    tripId: "t1",
    routeId: "A",
    direction: "SOUTH",
    directionLabel: "Downtown",
    headsign: null,
    assigned: true,
    status: "IN_TRANSIT_TO",
    stopId: "A36S",
    stationName: "Chambers St",
    complexId: "624",
    positionTime: "2026-12-04T16:59:40Z",
    seenInFeedAt: "2026-12-04T16:59:50Z",
    previousStop: null,
    nextStop: null,
    ...overrides,
  };
}

test("the heading prefers the headsign, then a sign that reads alone, then the direction", () => {
  assert.equal(trainHeading(train({ headsign: "Far Rockaway-Mott Av" })), "A toward Far Rockaway-Mott Av");
  assert.equal(trainDirectionText(train({ headsign: "Far Rockaway-Mott Av" })), "Toward Far Rockaway-Mott Av");
  assert.equal(trainHeading(train({})), "A Downtown");
  assert.equal(trainHeading(train({ directionLabel: "Manhattan", direction: "NORTH" })), "A Northbound");
});

test("the last report uses the feed's own status", () => {
  assert.equal(lastReportText(train({ status: "STOPPED_AT" })), "Stopped at Chambers St");
  assert.equal(lastReportText(train({ status: "INCOMING_AT" })), "Arriving at Chambers St");
  assert.equal(lastReportText(train({})), "On the way to Chambers St");
});

test("a moving train with both times says how far along we place it", () => {
  const moving = train({
    previousStop: { stopId: "A34S", stationName: "Canal St", complexId: "1", scheduledDeparture: "2026-12-04T16:58:00Z" },
    nextStop: {
      stopId: "A36S",
      stationName: "Chambers St",
      complexId: "624",
      time: "2026-12-04T17:01:00Z",
      scheduledArrival: "2026-12-04T17:00:00Z",
    },
  });
  // Scheduled run 2 min, predicted arrival 1 min away: half way.
  assert.match(placementText(moving, nowMs) ?? "", /about 50% of the way from Canal St to Chambers St/);
});

test("a normal stopped train needs no map placement note", () => {
  assert.equal(placementText(train({ status: "STOPPED_AT" }), nowMs), null);
});

test("a report stamped in the future shows its time without an age", () => {
  assert.equal(reportTimeText(train({ positionTime: "2026-12-04T17:05:00Z" }), nowMs), "12:05 PM");
  assert.equal(reportTimeText(train({ positionTime: "2026-12-04T16:59:40Z" }), nowMs), "11:59 AM, 20s ago");
});

test("a moving train with no previous stop is most likely waiting at its first stop", () => {
  assert.match(placementText(train({}), nowMs) ?? "", /waiting to start its trip there/);
});

test("ghost and unassigned trains explain why they are hollow", () => {
  const ghost = train({ status: "STOPPED_AT", positionTime: "2026-12-04T14:00:00Z" });
  assert.match(placementText(ghost, nowMs) ?? "", /not moved this train in 3 hours/);
  assert.match(placementText(train({ assigned: false }), nowMs) ?? "", /no train assigned yet/);
});
