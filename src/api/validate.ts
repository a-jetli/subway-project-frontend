import type {
  Arrival,
  Arrivals,
  Complex,
  Direction,
  FeedStatus,
  Line,
  NextStop,
  PreviousStop,
  Route,
  Station,
  Status,
  TimeSource,
  Track,
  Train,
  TrainStatus,
  Journey,
  Leg,
  LegType,
  Place,
  Places,
  RideStop,
  TripPlan,
  TripPoint,
  Wait,
} from "./types.ts";

export class ApiDataError extends Error {
  constructor(path: string, expected: string) {
    super(`${path}: expected ${expected}`);
    this.name = "ApiDataError";
  }
}

function readObject(value: unknown, path: string): Record<string, unknown> {
  const isPlainObject = typeof value === "object" && value !== null && !Array.isArray(value);
  if (!isPlainObject) {
    throw new ApiDataError(path, "an object");
  }
  return value as Record<string, unknown>;
}

function readString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw new ApiDataError(path, "a string");
  }
  return value;
}

function readNullableString(value: unknown, path: string): string | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new ApiDataError(path, "a string or null");
  }
  return value;
}

function readNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ApiDataError(path, "a number");
  }
  return value;
}

function readNullableNumber(value: unknown, path: string): number | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new ApiDataError(path, "a number or null");
  }
  return value;
}

function readBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") {
    throw new ApiDataError(path, "a boolean");
  }
  return value;
}

function readArray<T>(
  value: unknown,
  path: string,
  readItem: (item: unknown, itemPath: string) => T,
): T[] {
  if (!Array.isArray(value)) {
    throw new ApiDataError(path, "an array");
  }
  const items: T[] = [];
  for (let i = 0; i < value.length; i++) {
    const itemPath = `${path}[${i}]`;
    items.push(readItem(value[i], itemPath));
  }
  return items;
}

function readStringList(value: unknown, path: string): string[] {
  return readArray(value, path, readString);
}

function readDirection(value: unknown, path: string): Direction {
  if (value === "NORTH" || value === "SOUTH") {
    return value;
  }
  throw new ApiDataError(path, '"NORTH" or "SOUTH"');
}

function readTrainStatus(value: unknown, path: string): TrainStatus {
  if (value === "STOPPED_AT" || value === "INCOMING_AT" || value === "IN_TRANSIT_TO") {
    return value;
  }
  throw new ApiDataError(path, '"STOPPED_AT", "INCOMING_AT", or "IN_TRANSIT_TO"');
}

function readTimeSource(value: unknown, path: string): TimeSource {
  if (value === "SCHEDULED" || value === "LIVE" || value === "UNASSIGNED") {
    return value;
  }
  throw new ApiDataError(path, '"SCHEDULED", "LIVE", or "UNASSIGNED"');
}

function readStation(value: unknown, path: string): Station {
  const record = readObject(value, path);
  return {
    stationId: readString(record.stationId, `${path}.stationId`),
    name: readString(record.name, `${path}.name`),
    latitude: readNumber(record.latitude, `${path}.latitude`),
    longitude: readNumber(record.longitude, `${path}.longitude`),
    routeIds: readStringList(record.routeIds, `${path}.routeIds`),
    northLabel: readNullableString(record.northLabel, `${path}.northLabel`),
    southLabel: readNullableString(record.southLabel, `${path}.southLabel`),
  };
}

function readComplex(value: unknown, path: string): Complex {
  const record = readObject(value, path);
  const complexId = readString(record.complexId, `${path}.complexId`);
  const groupId = readString(record.groupId, `${path}.groupId`);
  const name = readString(record.name, `${path}.name`);
  const latitude = readNumber(record.latitude, `${path}.latitude`);
  const longitude = readNumber(record.longitude, `${path}.longitude`);
  const routeIds = readStringList(record.routeIds, `${path}.routeIds`);
  const stations = readArray(record.stations, `${path}.stations`, readStation);
  if (stations.length === 0) {
    throw new ApiDataError(`${path}.stations`, "at least one station");
  }
  return { complexId, groupId, name, latitude, longitude, routeIds, stations };
}

function readRoute(value: unknown, path: string): Route {
  const record = readObject(value, path);
  return {
    routeId: readString(record.routeId, `${path}.routeId`),
    shortName: readString(record.shortName, `${path}.shortName`),
    longName: readString(record.longName, `${path}.longName`),
    color: readString(record.color, `${path}.color`),
    textColor: readString(record.textColor, `${path}.textColor`),
  };
}

function readArrival(value: unknown, path: string): Arrival {
  const record = readObject(value, path);
  return {
    routeId: readString(record.routeId, `${path}.routeId`),
    direction: readDirection(record.direction, `${path}.direction`),
    directionLabel: readNullableString(record.directionLabel, `${path}.directionLabel`),
    headsign: readString(record.headsign, `${path}.headsign`),
    lastStationId: readNullableString(record.lastStationId, `${path}.lastStationId`),
    platformId: readString(record.platformId, `${path}.platformId`),
    time: readString(record.time, `${path}.time`),
    departureTime: readString(record.departureTime, `${path}.departureTime`),
    source: readTimeSource(record.source, `${path}.source`),
    tripId: readString(record.tripId, `${path}.tripId`),
    delaySeconds: readNullableNumber(record.delaySeconds, `${path}.delaySeconds`),
  };
}

function readPreviousStop(value: unknown, path: string): PreviousStop {
  const record = readObject(value, path);
  return {
    stopId: readString(record.stopId, `${path}.stopId`),
    stationName: readString(record.stationName, `${path}.stationName`),
    complexId: readString(record.complexId, `${path}.complexId`),
    scheduledDeparture: readString(record.scheduledDeparture, `${path}.scheduledDeparture`),
  };
}

function readNextStop(value: unknown, path: string): NextStop {
  const record = readObject(value, path);
  return {
    stopId: readString(record.stopId, `${path}.stopId`),
    stationName: readString(record.stationName, `${path}.stationName`),
    complexId: readString(record.complexId, `${path}.complexId`),
    time: readNullableString(record.time, `${path}.time`),
    scheduledArrival: readNullableString(record.scheduledArrival, `${path}.scheduledArrival`),
  };
}

function readTrain(value: unknown, path: string): Train {
  const record = readObject(value, path);
  let previousStop: PreviousStop | null = null;
  if (record.previousStop !== null) {
    previousStop = readPreviousStop(record.previousStop, `${path}.previousStop`);
  }
  let nextStop: NextStop | null = null;
  if (record.nextStop !== null) {
    nextStop = readNextStop(record.nextStop, `${path}.nextStop`);
  }
  return {
    tripId: readString(record.tripId, `${path}.tripId`),
    routeId: readString(record.routeId, `${path}.routeId`),
    direction: readDirection(record.direction, `${path}.direction`),
    directionLabel: readNullableString(record.directionLabel, `${path}.directionLabel`),
    headsign: readNullableString(record.headsign, `${path}.headsign`),
    assigned: readBoolean(record.assigned, `${path}.assigned`),
    status: readTrainStatus(record.status, `${path}.status`),
    stopId: readString(record.stopId, `${path}.stopId`),
    stationName: readString(record.stationName, `${path}.stationName`),
    complexId: readString(record.complexId, `${path}.complexId`),
    positionTime: readString(record.positionTime, `${path}.positionTime`),
    seenInFeedAt: readString(record.seenInFeedAt, `${path}.seenInFeedAt`),
    previousStop,
    nextStop,
  };
}

function readFeedStatus(value: unknown, path: string): FeedStatus {
  const record = readObject(value, path);
  return {
    feed: readString(record.feed, `${path}.feed`),
    feedTimestamp: readNullableString(record.feedTimestamp, `${path}.feedTimestamp`),
    ageSeconds: readNullableNumber(record.ageSeconds, `${path}.ageSeconds`),
    stale: readBoolean(record.stale, `${path}.stale`),
  };
}

function readLine(value: unknown, path: string): Line {
  const record = readObject(value, path);
  return {
    routeId: readString(record.routeId, `${path}.routeId`),
    paths: readArray(record.paths, `${path}.paths`, readStringList),
  };
}

export function parseStations(value: unknown): Complex[] {
  return readArray(value, "/api/stations", readComplex);
}

export function parseRoutes(value: unknown): Route[] {
  return readArray(value, "/api/routes", readRoute);
}

export function parseTrains(value: unknown): Train[] {
  return readArray(value, "/api/trains", readTrain);
}

export function parseStatus(value: unknown): Status {
  const path = "/api/status";
  const record = readObject(value, path);
  return {
    serverTime: readString(record.serverTime, `${path}.serverTime`),
    dataMayBeStale: readBoolean(record.dataMayBeStale, `${path}.dataMayBeStale`),
    feeds: readArray(record.feeds, `${path}.feeds`, readFeedStatus),
  };
}

export function parseArrivals(
  value: unknown,
  endpoint = "/api/stations/{complexId}/arrivals",
): Arrivals {
  const record = readObject(value, endpoint);
  return {
    complexId: readString(record.complexId, `${endpoint}.complexId`),
    name: readString(record.name, `${endpoint}.name`),
    from: readString(record.from, `${endpoint}.from`),
    until: readString(record.until, `${endpoint}.until`),
    arrivals: readArray(record.arrivals, `${endpoint}.arrivals`, readArrival),
  };
}

export function parseLines(value: unknown): Line[] {
  return readArray(value, "/api/lines", readLine);
}

// The backend sends each point as [latitude, longitude] to keep the list small.
function readTrackPoint(value: unknown, path: string): { latitude: number; longitude: number } {
  const pair = readArray(value, path, readNumber);
  if (pair.length !== 2) {
    throw new ApiDataError(path, "[latitude, longitude]");
  }
  return { latitude: pair[0], longitude: pair[1] };
}

function readTrack(value: unknown, path: string): Track {
  const record = readObject(value, path);
  const stationIds = readStringList(record.stationIds, `${path}.stationIds`);
  if (stationIds.length !== 2) {
    throw new ApiDataError(`${path}.stationIds`, "two station IDs");
  }
  const points = readArray(record.points, `${path}.points`, readTrackPoint);
  if (points.length < 2) {
    throw new ApiDataError(`${path}.points`, "at least two points");
  }
  return { stationIds: [stationIds[0], stationIds[1]], points };
}

export function parseTracks(value: unknown): Track[] {
  return readArray(value, "/api/tracks", readTrack);
}

function readLegType(value: unknown, path: string): LegType {
  if (value === "WALK" || value === "RIDE") {
    return value;
  }
  throw new ApiDataError(path, '"WALK" or "RIDE"');
}

function readPlace(value: unknown, path: string): Place {
  const record = readObject(value, path);
  return {
    name: readString(record.name, `${path}.name`),
    label: readString(record.label, `${path}.label`),
    latitude: readNumber(record.latitude, `${path}.latitude`),
    longitude: readNumber(record.longitude, `${path}.longitude`),
  };
}

function readTripPoint(value: unknown, path: string): TripPoint {
  const record = readObject(value, path);
  return {
    stationId: readNullableString(record.stationId, `${path}.stationId`),
    complexId: readNullableString(record.complexId, `${path}.complexId`),
    name: readNullableString(record.name, `${path}.name`),
    latitude: readNumber(record.latitude, `${path}.latitude`),
    longitude: readNumber(record.longitude, `${path}.longitude`),
  };
}

function readRideStop(value: unknown, path: string): RideStop {
  const record = readObject(value, path);
  return {
    stationId: readString(record.stationId, `${path}.stationId`),
    complexId: readString(record.complexId, `${path}.complexId`),
    name: readString(record.name, `${path}.name`),
    time: readString(record.time, `${path}.time`),
  };
}

function readLeg(value: unknown, path: string): Leg {
  const record = readObject(value, path);
  return {
    type: readLegType(record.type, `${path}.type`),
    routeId: readNullableString(record.routeId, `${path}.routeId`),
    directionLabel: readNullableString(record.directionLabel, `${path}.directionLabel`),
    headsign: readNullableString(record.headsign, `${path}.headsign`),
    tripId: readNullableString(record.tripId, `${path}.tripId`),
    from: readTripPoint(record.from, `${path}.from`),
    to: readTripPoint(record.to, `${path}.to`),
    departure: readString(record.departure, `${path}.departure`),
    arrival: readString(record.arrival, `${path}.arrival`),
    stops: readArray(record.stops, `${path}.stops`, readRideStop),
  };
}

function readWait(value: unknown, path: string): Wait {
  const record = readObject(value, path);
  return {
    stationName: readNullableString(record.stationName, `${path}.stationName`),
    from: readString(record.from, `${path}.from`),
    until: readString(record.until, `${path}.until`),
  };
}

function readJourney(value: unknown, path: string): Journey {
  const record = readObject(value, path);
  let longestWait: Wait | null = null;
  if (record.longestWait !== null) {
    longestWait = readWait(record.longestWait, `${path}.longestWait`);
  }
  return {
    departure: readString(record.departure, `${path}.departure`),
    arrival: readString(record.arrival, `${path}.arrival`),
    rides: readNumber(record.rides, `${path}.rides`),
    longestWait,
    legs: readArray(record.legs, `${path}.legs`, readLeg),
  };
}

export function parsePlaces(value: unknown, endpoint = "/api/places"): Places {
  const record = readObject(value, endpoint);
  return {
    places: readArray(record.places, `${endpoint}.places`, readPlace),
  };
}

export function parseTrips(value: unknown, endpoint = "/api/trips"): TripPlan {
  const record = readObject(value, endpoint);
  return {
    askedFor: readString(record.askedFor, `${endpoint}.askedFor`),
    journeys: readArray(record.journeys, `${endpoint}.journeys`, readJourney),
    closuresAvoided: readStringList(record.closuresAvoided, `${endpoint}.closuresAvoided`),
  };
}
