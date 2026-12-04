import type { Train } from "../api/types.ts";

export type PositionEstimate =
  | { kind: "between"; fromStationId: string; toStationId: string; progress: number }
  | { kind: "stopped"; stationId: string; progress: 0 }
  | { kind: "unknown"; stationId: string };

export type TrainClassification = "live" | "ghost" | "unassigned";

export type MarkerState = { distance: number };

export type MarkerTarget = { distance: number; stopped: boolean };

const GHOST_AGE_MS = 2 * 60 * 60 * 1000;
const EASING_TIME_MS = 500;

export function stationIdForStop(stopId: string): string {
  // NYC platform IDs append N or S to the parent station ID.
  return stopId.replace(/[NS]$/, "");
}

function timedProgress(train: Train, nowMs: number): number | null {
  const previousStop = train.previousStop;
  const nextStop = train.nextStop;
  if (previousStop === null || nextStop === null) {
    return null;
  }
  if (nextStop.time === null || nextStop.scheduledArrival === null) {
    return null;
  }

  const departureMs = Date.parse(previousStop.scheduledDeparture);
  const arrivalMs = Date.parse(nextStop.scheduledArrival);
  const predictedArrivalMs = Date.parse(nextStop.time);
  const scheduledRunMs = arrivalMs - departureMs;
  if (!Number.isFinite(scheduledRunMs) || scheduledRunMs <= 0) {
    return null;
  }
  const remainingMs = predictedArrivalMs - nowMs;
  const progress = 1 - remainingMs / scheduledRunMs;
  return Number.isFinite(progress) ? progress : null;
}

export function estimateProgress(train: Train, nowMs: number): PositionEstimate {
  const stationId = stationIdForStop(train.stopId);
  if (train.status === "STOPPED_AT") {
    return { kind: "stopped", stationId, progress: 0 };
  }

  const progress = timedProgress(train, nowMs);
  if (progress === null || train.previousStop === null || train.nextStop === null) {
    return { kind: "unknown", stationId };
  }

  const minimumProgress = train.status === "INCOMING_AT" ? 0.6 : 0;
  const clampedProgress = Math.min(0.93, Math.max(minimumProgress, progress));
  return {
    kind: "between",
    fromStationId: stationIdForStop(train.previousStop.stopId),
    toStationId: stationIdForStop(train.nextStop.stopId),
    progress: clampedProgress,
  };
}

export function classifyTrain(train: Train, nowMs: number): TrainClassification {
  if (!train.assigned) {
    return "unassigned";
  }
  const reportAgeMs = nowMs - Date.parse(train.positionTime);
  if (reportAgeMs > GHOST_AGE_MS) {
    return "ghost";
  }
  return "live";
}

// The renderer maps an estimate to distance along one directed trip path, then
// samples that path at the marker's distance, including any skipped stations.
// Keep the same distance origin and units between frames; reset for a new path.
export function stepMarker(
  previous: MarkerState | null,
  target: MarkerTarget,
  elapsedMs: number,
): MarkerState {
  // A confirmed stop takes precedence over an earlier position estimate.
  if (previous === null || target.stopped) {
    return { distance: target.distance };
  }
  const forwardDistance = Math.max(0, target.distance - previous.distance);
  const frameDurationMs = Math.max(0, elapsedMs);
  const easingFraction = 1 - Math.exp(-frameDurationMs / EASING_TIME_MS);
  const distance = previous.distance + forwardDistance * easingFraction;
  return { distance };
}
