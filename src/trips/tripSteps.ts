import type { Journey } from "../api/types.ts";
import { formatClockTime } from "../time.ts";

export type TripStep =
  | {
    kind: "ride";
    routeId: string;
    toward: string | null;
    fromName: string;
    toName: string;
    departureText: string;
    arrivalText: string;
    minutes: number;
    stopCount: number;
  }
  | { kind: "walk"; toName: string; minutes: number }
  // A walk between two platforms of one station complex, such as from the A to the F at W 4 St.
  | { kind: "change"; stationName: string; minutes: number };

export function tripSteps(journey: Journey, startName: string, destinationName: string): TripStep[] {
  const steps: TripStep[] = [];
  for (const leg of journey.legs) {
    const departureMs = Date.parse(leg.departure);
    const durationMs = Date.parse(leg.arrival) - departureMs;
    const minutes = Math.max(1, Math.round(durationMs / 60_000));
    const toName = leg.to.name ?? destinationName;

    if (leg.type === "WALK") {
      if (durationMs < 30_000) {
        continue;
      }
      const sameComplex = leg.from.complexId !== null && leg.from.complexId === leg.to.complexId;
      if (sameComplex) {
        steps.push({ kind: "change", stationName: toName, minutes });
      } else {
        steps.push({ kind: "walk", toName, minutes });
      }
      continue;
    }
    if (leg.routeId !== null) {
      steps.push({
        kind: "ride",
        routeId: leg.routeId,
        toward: leg.headsign ?? leg.directionLabel,
        fromName: leg.from.name ?? startName,
        toName,
        departureText: formatClockTime(new Date(departureMs)),
        arrivalText: formatClockTime(new Date(departureMs + durationMs)),
        minutes,
        stopCount: leg.stops.length - 1,
      });
    }
  }
  return steps;
}
