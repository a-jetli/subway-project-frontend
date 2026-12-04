import assert from "node:assert/strict";
import { test } from "node:test";
import type { Train } from "../api/types.ts";
import { classifyTrain, estimateProgress, stepMarker } from "./positionEstimate.ts";

const NOW_MS = Date.parse("2026-12-04T07:04:00Z");

function makeTrain(): Train {
  return {
    tripId: "test-trip",
    routeId: "1",
    direction: "SOUTH",
    directionLabel: "Downtown",
    headsign: "South Ferry",
    assigned: true,
    status: "IN_TRANSIT_TO",
    stopId: "127S",
    stationName: "Times Sq-42 St",
    complexId: "611",
    positionTime: "2026-12-04T07:03:50Z",
    seenInFeedAt: "2026-12-04T07:03:55Z",
    previousStop: {
      stopId: "126S",
      stationName: "50 St",
      complexId: "316",
      scheduledDeparture: "2026-12-04T07:00:00Z",
    },
    nextStop: {
      stopId: "127S",
      stationName: "Times Sq-42 St",
      complexId: "611",
      time: "2026-12-04T07:05:00Z",
      scheduledArrival: "2026-12-04T07:02:00Z",
    },
  };
}

test("estimateProgress uses predicted time remaining and scheduled run time", () => {
  const estimate = estimateProgress(makeTrain(), NOW_MS);
  assert.deepEqual(estimate, {
    kind: "between", fromStationId: "126", toStationId: "127", progress: 0.5,
  });
});

test("estimateProgress caps a moving train at 0.93 before its prediction passes", () => {
  const estimate = estimateProgress(makeTrain(), NOW_MS + 59_000);
  assert.equal(estimate.kind, "between");
  assert.equal(estimate.progress, 0.93);
});

test("estimateProgress floors INCOMING_AT at 0.6", () => {
  const train = makeTrain();
  train.status = "INCOMING_AT";
  const estimate = estimateProgress(train, NOW_MS);
  assert.equal(estimate.kind, "between");
  assert.equal(estimate.progress, 0.6);
});

test("estimateProgress puts STOPPED_AT at its reported station", () => {
  const train = makeTrain();
  train.status = "STOPPED_AT";
  train.stopId = "126S";
  assert.deepEqual(estimateProgress(train, NOW_MS), {
    kind: "stopped", stationId: "126", progress: 0,
  });
});

test("estimateProgress puts a train without previousStop at its reported station", () => {
  const train = makeTrain();
  train.previousStop = null;
  assert.deepEqual(estimateProgress(train, NOW_MS), { kind: "unknown", stationId: "127" });
});

test("estimateProgress caps a prediction that has already passed", () => {
  const estimate = estimateProgress(makeTrain(), NOW_MS + 120_000);
  assert.equal(estimate.kind, "between");
  assert.equal(estimate.progress, 0.93);
});

test("estimateProgress floors negative progress at zero", () => {
  const estimate = estimateProgress(makeTrain(), NOW_MS - 120_000);
  assert.equal(estimate.kind, "between");
  assert.equal(estimate.progress, 0);
});

test("estimateProgress falls back when nextStop or either arrival time is missing", () => {
  const missingNextStop = makeTrain();
  missingNextStop.nextStop = null;
  const missingPrediction = makeTrain();
  missingPrediction.nextStop!.time = null;
  const missingSchedule = makeTrain();
  missingSchedule.nextStop!.scheduledArrival = null;
  for (const train of [missingNextStop, missingPrediction, missingSchedule]) {
    assert.deepEqual(estimateProgress(train, NOW_MS), { kind: "unknown", stationId: "127" });
  }
});

test("estimateProgress falls back for zero, negative, or unusable scheduled run times", () => {
  for (const arrival of ["2026-12-04T07:00:00Z", "2026-12-04T06:59:00Z", "invalid"]) {
    const train = makeTrain();
    train.nextStop!.scheduledArrival = arrival;
    assert.deepEqual(estimateProgress(train, NOW_MS), { kind: "unknown", stationId: "127" });
  }
});

test("estimateProgress falls back for an unusable predicted arrival", () => {
  const train = makeTrain();
  train.nextStop!.time = "invalid";
  assert.deepEqual(estimateProgress(train, NOW_MS), { kind: "unknown", stationId: "127" });
});

test("estimateProgress strips one direction suffix and preserves letters in station IDs", () => {
  for (const stopId of ["L06N", "S31S", "127N", "L06"]) {
    const train = makeTrain();
    train.previousStop = null;
    train.stopId = stopId;
    const expectedId = stopId === "L06" ? stopId : stopId.slice(0, -1);
    assert.deepEqual(estimateProgress(train, NOW_MS), { kind: "unknown", stationId: expectedId });
  }
});

test("classifyTrain uses positionTime and becomes ghost only after two hours", () => {
  const train = makeTrain();
  train.positionTime = "2026-12-04T05:04:00Z";
  assert.equal(classifyTrain(train, NOW_MS), "live");
  assert.equal(classifyTrain(train, NOW_MS + 1), "ghost");
});

test("classifyTrain gives unassigned precedence over an old report", () => {
  const train = makeTrain();
  train.assigned = false;
  assert.equal(classifyTrain(train, NOW_MS), "unassigned");
  train.positionTime = "2026-12-03T05:04:00Z";
  assert.equal(classifyTrain(train, NOW_MS), "unassigned");
});

test("stepMarker starts at its first target", () => {
  assert.deepEqual(stepMarker(null, { distance: 250, stopped: false }, 16), { distance: 250 });
});

test("stepMarker eases forward without overshooting or changing previous state", () => {
  const previous = { distance: 100 };
  const next = stepMarker(previous, { distance: 200, stopped: false }, 16);
  assert.ok(next.distance > 100 && next.distance < 200);
  assert.deepEqual(previous, { distance: 100 });
});

test("stepMarker never moves backward toward a corrected moving estimate", () => {
  const previous = { distance: 150 };
  assert.deepEqual(stepMarker(previous, { distance: 100, stopped: false }, 500), previous);
});

test("stepMarker snaps onto STOPPED_AT even when correcting an earlier overestimate", () => {
  const stopped = { distance: 200, stopped: true };
  assert.deepEqual(stepMarker({ distance: 150 }, stopped, 0), { distance: 200 });
  assert.deepEqual(stepMarker({ distance: 250 }, stopped, 16), { distance: 200 });
});

test("stepMarker glides through skipped stations along the same directed path", () => {
  const target = { distance: 400, stopped: false };
  let marker = { distance: 50 };
  for (const stationDistance of [100, 200, 300]) {
    let frames = 0;
    while (marker.distance < stationDistance && frames < 200) {
      const next = stepMarker(marker, target, 16);
      assert.ok(next.distance >= marker.distance && next.distance < target.distance);
      marker = next;
      frames++;
    }
    assert.ok(marker.distance >= stationDistance);
  }
});

test("stepMarker gives the same result for equal elapsed time split into frames", () => {
  const target = { distance: 400, stopped: false };
  const firstHalf = stepMarker({ distance: 50 }, target, 50);
  const twoFrames = stepMarker(firstHalf, target, 50);
  const oneFrame = stepMarker({ distance: 50 }, target, 100);
  assert.ok(Math.abs(twoFrames.distance - oneFrame.distance) < 1e-10);
});

test("stepMarker holds still when elapsed time is zero or negative", () => {
  for (const elapsedMs of [0, -16]) {
    assert.deepEqual(stepMarker({ distance: 50 }, { distance: 400, stopped: false }, elapsedMs), {
      distance: 50,
    });
  }
});
