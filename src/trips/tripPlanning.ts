import type { Journey, Place } from "../api/types.ts";
import { NYC_TIME_ZONE, formatClockTime } from "../time.ts";

const nycDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: NYC_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// One end of a trip as the rider picked it: a station from the list, or a place from place search.
export type TripEndChoice =
  | { kind: "station"; groupId: string; name: string }
  | { kind: "place"; place: Place };

// What /api/trips takes for from and to: a groupId, or "lat,lon" for a place.
export function tripEndpoint(choice: TripEndChoice): string {
  if (choice.kind === "station") {
    return choice.groupId;
  }
  return `${choice.place.latitude},${choice.place.longitude}`;
}

export function tripEndName(choice: TripEndChoice): string {
  if (choice.kind === "station") {
    return choice.name;
  }
  return choice.place.name;
}

// missed: the first train already left, so the rider needs a new plan.
export type TripHeadline = { arrive: string; detail: string; missed: boolean };

// Under a minute away counts as now: the planner already picked the latest departure that still makes it.
const LEAVE_NOW_MS = 60_000;

// design.md, Trip view: "Arrive 9:02 AM" big, then "21 min, 1 change. Leave now."
export function tripHeadline(journey: Journey, nowMs: number): TripHeadline {
  const departureMs = Date.parse(journey.departure);
  const arrivalMs = Date.parse(journey.arrival);

  let arrive = `Arrive ${formatClockTime(new Date(arrivalMs))}`;
  if (nycDate(arrivalMs) !== nycDate(nowMs)) {
    arrive = `${arrive} tomorrow`;
  }

  const minutes = Math.round((arrivalMs - departureMs) / 60_000);
  const changes = Math.max(0, journey.rides - 1);
  let changesText = "direct";
  if (changes === 1) {
    changesText = "1 change";
  } else if (changes > 1) {
    changesText = `${changes} changes`;
  }

  let leave = `Leave at ${formatClockTime(new Date(departureMs))}.`;
  if (departureMs - nowMs < LEAVE_NOW_MS) {
    leave = "Leave now.";
  }
  const firstTrainMs = firstTrainDepartureMs(journey);
  const missed = firstTrainMs !== null && firstTrainMs < nowMs;
  if (missed) {
    leave = `The first train left at ${formatClockTime(new Date(firstTrainMs))}.`;
  }
  return { arrive, detail: `${minutes} min, ${changesText}. ${leave}`, missed };
}

// Null for a trip that is all walking.
function firstTrainDepartureMs(journey: Journey): number | null {
  for (const leg of journey.legs) {
    if (leg.type === "RIDE") {
      return Date.parse(leg.departure);
    }
  }
  return null;
}

function nycDate(ms: number): string {
  return nycDateFormatter.format(new Date(ms));
}

// The backend's 400 reasons are written for developers ("from and to are close enough to walk."),
// so the ones a rider can hit get rider copy here. Anything else shows as the backend wrote it.
// serverMessage is ApiHttpError.serverMessage, or null when the request failed without one.
export function tripErrorMessage(serverMessage: string | null): string {
  if (serverMessage === null) {
    return "Couldn't plan this trip. Try again.";
  }
  if (serverMessage.includes("close enough to walk")) {
    return "You're close enough to walk.";
  }
  if (serverMessage.includes("same station")) {
    return "Start and end are the same station.";
  }
  if (serverMessage.startsWith("from is outside")) {
    return "Your start is outside New York City.";
  }
  if (serverMessage.startsWith("to is outside")) {
    return "Your destination is outside New York City.";
  }
  return serverMessage;
}
