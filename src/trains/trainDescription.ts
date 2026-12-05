import type { Train } from "../api/types.ts";
import { lineLabel } from "../lineColors.ts";
import { formatClockTime, formatFeedAge } from "../time.ts";
import { classifyTrain } from "./positionEstimate.ts";

// The words on the train sheet (design.md, Panels), built only from what /api/trains sends.

// Sign labels that read well on their own. Others ("Manhattan", "Last Stop") need context.
export const STANDALONE_SIGNS = new Set(["Uptown", "Downtown", "Northbound", "Southbound", "Eastbound", "Westbound"]);

// Where the train is headed: "Toward Far Rockaway-Mott Av", "Downtown", or "Northbound".
export function trainDirectionText(train: Train): string {
  if (train.headsign !== null) {
    return `Toward ${train.headsign}`;
  }
  if (train.directionLabel !== null && STANDALONE_SIGNS.has(train.directionLabel)) {
    return train.directionLabel;
  }
  if (train.direction === "NORTH") {
    return "Northbound";
  }
  return "Southbound";
}

// The same with the line in front, for labels that have no line mark beside them.
export function trainHeading(train: Train): string {
  const label = lineLabel(train.routeId);
  if (train.headsign !== null) {
    return `${label} toward ${train.headsign}`;
  }
  return `${label} ${trainDirectionText(train)}`;
}

// "Stopped at Canal St", from the feed's own status word.
export function lastReportText(train: Train): string {
  if (train.status === "STOPPED_AT") {
    return `Stopped at ${train.stationName}`;
  }
  if (train.status === "INCOMING_AT") {
    return `Arriving at ${train.stationName}`;
  }
  return `On the way to ${train.stationName}`;
}

export function reportTimeText(train: Train, nowMs: number): string {
  const clock = formatClockTime(new Date(train.positionTime));
  const ageSeconds = (nowMs - Date.parse(train.positionTime)) / 1000;
  // MTA sometimes stamps a report with a time still to come (seen on the SIR), so an
  // age would read "0s ago". Show only the time then.
  if (ageSeconds < 0) {
    return clock;
  }
  return `${clock}, ${formatFeedAge(ageSeconds)} ago`;
}

function wholeHoursAgo(iso: string, nowMs: number): string {
  const hours = Math.floor((nowMs - Date.parse(iso)) / 3_600_000);
  if (hours === 1) {
    return "1 hour";
  }
  return `${hours} hours`;
}

// A short note for a train that isn't simply where MTA last saw it. Null for most trains.
export function trainNote(train: Train, nowMs: number): string | null {
  const classification = classifyTrain(train, nowMs);
  if (classification === "ghost") {
    return `Hasn't moved in ${wholeHoursAgo(train.positionTime, nowMs)}. Probably parked.`;
  }
  if (classification === "unassigned") {
    return "No train assigned yet.";
  }
  // design.md, Trains: most trains with no previous stop are waiting at their first stop,
  // which MTA reports as "on the way to" it.
  if (train.status !== "STOPPED_AT" && train.previousStop === null) {
    return `Probably waiting to start its trip at ${train.stationName}.`;
  }
  return null;
}
