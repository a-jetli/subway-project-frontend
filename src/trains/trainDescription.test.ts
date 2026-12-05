import test from "node:test";
import assert from "node:assert/strict";
import type { Train } from "../api/types.ts";
import { lastReportText, trainNote, reportTimeText, trainDirectionText, trainHeading } from "./trainDescription.ts";
import { makeTrain } from "./trainFixtures.ts";

const nowMs = Date.parse("2026-12-04T17:00:00Z");

function train(overrides: Partial<Train> = {}): Train {
  return makeTrain({
    routeId: "A",
    headsign: null,
    stopId: "A36S",
    stationName: "Chambers St",
    complexId: "624",
    positionTime: "2026-12-04T16:59:40Z",
    seenInFeedAt: "2026-12-04T16:59:50Z",
    ...overrides,
  });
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

test("a moving train between two known stops needs no note", () => {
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
  assert.equal(trainNote(moving, nowMs), null);
});

test("a normal stopped train needs no note", () => {
  assert.equal(trainNote(train({ status: "STOPPED_AT" }), nowMs), null);
});

test("a report stamped in the future shows its time without an age", () => {
  assert.equal(reportTimeText(train({ positionTime: "2026-12-04T17:05:00Z" }), nowMs), "12:05 PM");
  assert.equal(reportTimeText(train({ positionTime: "2026-12-04T16:59:40Z" }), nowMs), "11:59 AM, 20s ago");
});

test("a moving train with no previous stop is most likely waiting at its first stop", () => {
  assert.equal(trainNote(train({}), nowMs), "Probably waiting to start its trip at Chambers St.");
});

test("ghost and unassigned trains say why they are hollow", () => {
  const ghost = train({ status: "STOPPED_AT", positionTime: "2026-12-04T14:00:00Z" });
  assert.equal(trainNote(ghost, nowMs), "Hasn't moved in 3 hours. Probably parked.");
  assert.equal(trainNote(train({ assigned: false }), nowMs), "No train assigned yet.");
});
