// Mirrors the JSON shapes in the backend's ApiJson.java.
// Timestamps stay ISO-8601 strings as the API sends them.

export type Direction = "NORTH" | "SOUTH";

export type TrainStatus = "STOPPED_AT" | "INCOMING_AT" | "IN_TRANSIT_TO";

export type TimeSource = "SCHEDULED" | "LIVE" | "UNASSIGNED";

export type Station = {
  stationId: string;
  name: string;
  latitude: number;
  longitude: number;
  routeIds: string[];
  northLabel: string | null;
  southLabel: string | null;
};

export type Complex = {
  complexId: string;
  groupId: string;
  name: string;
  latitude: number;
  longitude: number;
  routeIds: string[];
  stations: Station[];
};

export type Route = {
  routeId: string;
  shortName: string;
  longName: string;
  color: string;
  textColor: string;
};

export type Arrival = {
  routeId: string;
  direction: Direction;
  directionLabel: string | null;
  headsign: string;
  lastStationId: string | null;
  platformId: string;
  time: string;
  // When the train leaves the platform. Same as time when MTA gives no departure.
  departureTime: string;
  source: TimeSource;
  tripId: string;
  delaySeconds: number | null;
};

export type Arrivals = {
  complexId: string;
  name: string;
  from: string;
  until: string;
  arrivals: Arrival[];
};

export type PreviousStop = {
  stopId: string;
  stationName: string;
  complexId: string;
  scheduledDeparture: string;
};

export type NextStop = {
  stopId: string;
  stationName: string;
  complexId: string;
  time: string | null;
  scheduledArrival: string | null;
};

export type Train = {
  tripId: string;
  routeId: string;
  direction: Direction;
  directionLabel: string | null;
  headsign: string | null;
  assigned: boolean;
  status: TrainStatus;
  stopId: string;
  stationName: string;
  complexId: string;
  positionTime: string;
  seenInFeedAt: string;
  previousStop: PreviousStop | null;
  nextStop: NextStop | null;
};

export type FeedStatus = {
  feed: string;
  feedTimestamp: string | null;
  ageSeconds: number | null;
  stale: boolean;
};

export type Status = {
  serverTime: string;
  dataMayBeStale: boolean;
  feeds: FeedStatus[];
};

// GET /api/tracks: the real track between two neighboring stations, starting at stationIds[0].
// Pairs the schedule has no shape for are absent; the map draws those straight.
export type Track = {
  stationIds: [string, string];
  points: { latitude: number; longitude: number }[];
};

export type Line = {
  routeId: string;
  paths: string[][];
};

export type Place = {
  name: string;
  label: string;
  latitude: number;
  longitude: number;
};

export type Places = {
  places: Place[];
};

export type LegType = "WALK" | "RIDE";

export type TripPoint = {
  stationId: string | null;
  complexId: string | null;
  name: string | null;
  latitude: number;
  longitude: number;
};

export type RideStop = {
  stationId: string;
  complexId: string;
  name: string;
  time: string;
};

export type Leg = {
  type: LegType;
  routeId: string | null;
  directionLabel: string | null;
  headsign: string | null;
  tripId: string | null;
  from: TripPoint;
  to: TripPoint;
  departure: string;
  arrival: string;
  stops: RideStop[];
};

export type Wait = {
  stationName: string | null;
  from: string;
  until: string;
};

export type Journey = {
  departure: string;
  arrival: string;
  rides: number;
  longestWait: Wait | null;
  legs: Leg[];
};

export type TripPlan = {
  askedFor: string;
  journeys: Journey[];
  closuresAvoided: string[];
};
