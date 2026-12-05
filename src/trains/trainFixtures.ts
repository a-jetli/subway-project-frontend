import type { Train } from "../api/types.ts";

export function makeTrain(overrides: Partial<Train> = {}): Train {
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
    previousStop: null,
    nextStop: null,
    ...overrides,
  };
}
