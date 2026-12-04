import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ApiDataError,
  parseArrivals,
  parseLines,
  parseRoutes,
  parseStations,
  parseStatus,
  parseTrains,
} from "./validate.ts";

// Each fixture below is one real record copied from a saved backend response,
// except sampleLine (the /api/lines endpoint is still in progress).

const sampleComplex = {
  complexId: "119",
  name: "1 Av",
  latitude: 40.730953,
  longitude: -73.981628,
  routeIds: ["L"],
  stations: [
    {
      stationId: "L06",
      name: "1 Av",
      latitude: 40.730953,
      longitude: -73.981628,
      routeIds: ["L"],
      northLabel: "West Side",
      southLabel: "Brooklyn",
    },
  ],
};

const sampleRoute = {
  routeId: "1",
  shortName: "1",
  longName: "Broadway - 7 Avenue Local",
  color: "D82233",
  textColor: "FFFFFF",
};

const sampleTrain = {
  tripId: "007450_1..N15R",
  routeId: "1",
  direction: "NORTH",
  directionLabel: "Uptown",
  headsign: "Van Cortlandt Park-242 St",
  assigned: true,
  status: "STOPPED_AT",
  stopId: "113N",
  stationName: "157 St",
  complexId: "303",
  positionTime: "2026-12-04T07:03:45Z",
  seenInFeedAt: "2026-12-04T07:03:55Z",
  previousStop: {
    stopId: "113N",
    stationName: "157 St",
    complexId: "303",
    scheduledDeparture: "2026-12-04T06:54:00Z",
  },
  nextStop: {
    stopId: "112N",
    stationName: "168 St-Washington Hts",
    complexId: "605",
    time: "2026-12-04T07:05:45Z",
    scheduledArrival: "2026-12-04T06:55:30Z",
  },
};

const sampleStatus = {
  serverTime: "2026-12-04T07:04:05.831679Z",
  dataMayBeStale: false,
  feeds: [
    {
      feed: "ACE",
      feedTimestamp: "2026-12-04T07:03:56Z",
      ageSeconds: 9,
      stale: false,
    },
  ],
};

const sampleArrivals = {
  complexId: "611",
  name: "Times Sq-42 St / 42 St-Port Authority Bus Terminal",
  from: "2026-12-04T07:04:05.840656Z",
  until: "2026-12-04T08:04:05.840656Z",
  arrivals: [
    {
      routeId: "1",
      direction: "SOUTH",
      directionLabel: "Downtown",
      headsign: "South Ferry",
      platformId: "127S",
      time: "2026-12-04T07:05:02Z",
      source: "LIVE",
      tripId: "008550_1..S15R",
      delaySeconds: 152,
    },
  ],
};

const sampleLine = {
  routeId: "L",
  paths: [["L01", "L02", "L03"]],
};

test("parseStations accepts a real complex record", () => {
  const result = parseStations([sampleComplex]);
  assert.deepEqual(result, [sampleComplex]);
});

test("parseRoutes accepts a real route record", () => {
  const result = parseRoutes([sampleRoute]);
  assert.deepEqual(result, [sampleRoute]);
});

test("parseTrains accepts a real train record", () => {
  const result = parseTrains([sampleTrain]);
  assert.deepEqual(result, [sampleTrain]);
});

test("parseStatus accepts a real status record", () => {
  const result = parseStatus(sampleStatus);
  assert.deepEqual(result, sampleStatus);
});

test("parseArrivals accepts a real arrivals record", () => {
  const result = parseArrivals(sampleArrivals, "/api/stations/611/arrivals");
  assert.deepEqual(result, sampleArrivals);
});

test("parseLines accepts a line record", () => {
  const result = parseLines([sampleLine]);
  assert.deepEqual(result, [sampleLine]);
});

test("parseStations rejects a missing required field with its path", () => {
  const badStation = { ...sampleComplex.stations[0], name: undefined };
  const badComplex = { ...sampleComplex, stations: [badStation] };
  assert.throws(
    () => parseStations([badComplex]),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/stations[0].stations[0].name: expected a string");
      return true;
    },
  );
});

test("parseRoutes rejects a missing required field with its path", () => {
  const badRoute = { ...sampleRoute, color: undefined };
  assert.throws(
    () => parseRoutes([badRoute]),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/routes[0].color: expected a string");
      return true;
    },
  );
});

test("parseTrains rejects a missing required field with its path", () => {
  const badTrain = {
    ...sampleTrain,
    previousStop: { ...sampleTrain.previousStop, scheduledDeparture: undefined },
  };
  assert.throws(
    () => parseTrains([badTrain]),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(
        error.message,
        "/api/trains[0].previousStop.scheduledDeparture: expected a string",
      );
      return true;
    },
  );
});

test("parseStatus rejects a missing required field with its path", () => {
  const badFeed = { ...sampleStatus.feeds[0], stale: undefined };
  const badStatus = { ...sampleStatus, feeds: [badFeed] };
  assert.throws(
    () => parseStatus(badStatus),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/status.feeds[0].stale: expected a boolean");
      return true;
    },
  );
});

test("parseArrivals rejects a missing required field with its path", () => {
  const badArrival = { ...sampleArrivals.arrivals[0], platformId: undefined };
  const badArrivals = { ...sampleArrivals, arrivals: [badArrival] };
  assert.throws(
    () => parseArrivals(badArrivals, "/api/stations/611/arrivals"),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(
        error.message,
        "/api/stations/611/arrivals.arrivals[0].platformId: expected a string",
      );
      return true;
    },
  );
});

test("parseLines rejects a bad stop ID with its path", () => {
  const badLine = { routeId: "L", paths: [["L01", 42]] };
  assert.throws(
    () => parseLines([badLine]),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/lines[0].paths[0][1]: expected a string");
      return true;
    },
  );
});

test("parseStations allows null platform labels", () => {
  const stationWithNullLabels = {
    ...sampleComplex.stations[0],
    northLabel: null,
    southLabel: null,
  };
  const complexWithNullLabels = { ...sampleComplex, stations: [stationWithNullLabels] };
  const result = parseStations([complexWithNullLabels]);
  assert.equal(result[0].stations[0].northLabel, null);
  assert.equal(result[0].stations[0].southLabel, null);
});

test("parseTrains allows null optional fields", () => {
  const trainWithoutMatch = {
    ...sampleTrain,
    directionLabel: null,
    headsign: null,
    previousStop: null,
    nextStop: null,
  };
  const trainWithNullNextTimes = {
    ...sampleTrain,
    nextStop: {
      ...sampleTrain.nextStop,
      time: null,
      scheduledArrival: null,
    },
  };
  const result = parseTrains([trainWithoutMatch, trainWithNullNextTimes]);
  assert.equal(result[0].directionLabel, null);
  assert.equal(result[0].headsign, null);
  assert.equal(result[0].previousStop, null);
  assert.equal(result[0].nextStop, null);
  assert.equal(result[1].nextStop?.time, null);
  assert.equal(result[1].nextStop?.scheduledArrival, null);
});

test("parseStatus allows null feedTimestamp and ageSeconds", () => {
  const statusWithMissingFeed = {
    ...sampleStatus,
    dataMayBeStale: true,
    feeds: [
      {
        feed: "ACE",
        feedTimestamp: null,
        ageSeconds: null,
        stale: true,
      },
    ],
  };
  const result = parseStatus(statusWithMissingFeed);
  assert.equal(result.feeds[0].feedTimestamp, null);
  assert.equal(result.feeds[0].ageSeconds, null);
});

test("parseArrivals allows null directionLabel and delaySeconds", () => {
  const arrivalWithNulls = {
    ...sampleArrivals.arrivals[0],
    directionLabel: null,
    delaySeconds: null,
  };
  const result = parseArrivals({ ...sampleArrivals, arrivals: [arrivalWithNulls] });
  assert.equal(result.arrivals[0].directionLabel, null);
  assert.equal(result.arrivals[0].delaySeconds, null);
});

test("parseTrains rejects an unknown direction", () => {
  const badTrain = { ...sampleTrain, direction: "EAST" };
  assert.throws(
    () => parseTrains([badTrain]),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, '/api/trains[0].direction: expected "NORTH" or "SOUTH"');
      return true;
    },
  );
});

test("parseTrains rejects an unknown train status", () => {
  const badTrain = { ...sampleTrain, status: "DEPARTED" };
  assert.throws(
    () => parseTrains([badTrain]),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(
        error.message,
        '/api/trains[0].status: expected "STOPPED_AT", "INCOMING_AT", or "IN_TRANSIT_TO"',
      );
      return true;
    },
  );
});

test("parseArrivals rejects an unknown time source", () => {
  const badArrival = { ...sampleArrivals.arrivals[0], source: "ESTIMATED" };
  const badArrivals = { ...sampleArrivals, arrivals: [badArrival] };
  assert.throws(
    () => parseArrivals(badArrivals, "/api/stations/611/arrivals"),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(
        error.message,
        '/api/stations/611/arrivals.arrivals[0].source: expected "SCHEDULED", "LIVE", or "UNASSIGNED"',
      );
      return true;
    },
  );
});
