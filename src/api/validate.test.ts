import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ApiDataError,
  parseArrivals,
  parseLines,
  parsePlaces,
  parseRoutes,
  parseStations,
  parseStatus,
  parseTrains,
  parseTrips,
} from "./validate.ts";

// Each fixture below is one real record copied from a saved backend response,
// except sampleLine (the /api/lines endpoint is still in progress).

const sampleComplex = {
  complexId: "119",
  groupId: "119",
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
      lastStationId: "142",
      platformId: "127S",
      time: "2026-12-04T07:05:02Z",
      departureTime: "2026-12-04T07:05:32Z",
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

test("parseStations rejects a missing groupId with its path", () => {
  const badComplex = { ...sampleComplex, groupId: undefined };
  assert.throws(
    () => parseStations([badComplex]),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/stations[0].groupId: expected a string");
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

test("parseArrivals allows null directionLabel, lastStationId, and delaySeconds", () => {
  const arrivalWithNulls = {
    ...sampleArrivals.arrivals[0],
    directionLabel: null,
    lastStationId: null,
    delaySeconds: null,
  };
  const result = parseArrivals({ ...sampleArrivals, arrivals: [arrivalWithNulls] });
  assert.equal(result.arrivals[0].directionLabel, null);
  assert.equal(result.arrivals[0].lastStationId, null);
  assert.equal(result.arrivals[0].delaySeconds, null);
});

test("parseArrivals rejects a non-string lastStationId with its path", () => {
  const badArrival = { ...sampleArrivals.arrivals[0], lastStationId: 142 };
  const badArrivals = { ...sampleArrivals, arrivals: [badArrival] };
  assert.throws(
    () => parseArrivals(badArrivals, "/api/stations/611/arrivals"),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(
        error.message,
        "/api/stations/611/arrivals.arrivals[0].lastStationId: expected a string or null",
      );
      return true;
    },
  );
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

const samplePlaces = {
  places: [
    {
      name: "Bryant Park",
      label: "Bryant Park, Midtown, Manhattan, New York",
      latitude: 40.753596,
      longitude: -73.983233,
    },
  ],
};

const sampleTripPlan = {
  askedFor: "2026-12-04T22:03:00Z",
  closuresAvoided: ["59 St-Columbus Circle"],
  journeys: [
    {
      departure: "2026-12-04T22:03:00Z",
      arrival: "2026-12-04T22:18:00Z",
      rides: 1,
      longestWait: {
        stationName: "Times Sq-42 St",
        from: "2026-12-04T22:07:00Z",
        until: "2026-12-04T22:10:00Z",
      },
      legs: [
        {
          type: "WALK",
          routeId: null,
          directionLabel: null,
          headsign: null,
          tripId: null,
          from: {
            stationId: null,
            complexId: null,
            name: null,
            latitude: 40.753596,
            longitude: -73.983233,
          },
          to: {
            stationId: "127",
            complexId: "611",
            name: "Times Sq-42 St",
            latitude: 40.75529,
            longitude: -73.987495,
          },
          departure: "2026-12-04T22:03:00Z",
          arrival: "2026-12-04T22:07:00Z",
          stops: [],
        },
        {
          type: "RIDE",
          routeId: "1",
          directionLabel: null,
          headsign: "South Ferry",
          tripId: "008550_1..S15R",
          from: {
            stationId: "127",
            complexId: "611",
            name: "Times Sq-42 St",
            latitude: 40.75529,
            longitude: -73.987495,
          },
          to: {
            stationId: "132",
            complexId: "601",
            name: "14 St",
            latitude: 40.737826,
            longitude: -74.000201,
          },
          departure: "2026-12-04T22:10:00Z",
          arrival: "2026-12-04T22:18:00Z",
          stops: [
            {
              stationId: "128",
              complexId: "318",
              name: "34 St-Penn Station",
              time: "2026-12-04T22:12:00Z",
            },
            {
              stationId: "132",
              complexId: "601",
              name: "14 St",
              time: "2026-12-04T22:18:00Z",
            },
          ],
        },
      ],
    },
  ],
};

test("parsePlaces accepts a places record", () => {
  const result = parsePlaces(samplePlaces, "/api/places?q=Bryant+Park");
  assert.deepEqual(result, samplePlaces);
});

test("parsePlaces accepts an empty places list", () => {
  const emptyPlaces = { places: [] };
  const result = parsePlaces(emptyPlaces);
  assert.deepEqual(result, emptyPlaces);
});

test("parseTrips accepts a trip plan with walk and ride legs", () => {
  const result = parseTrips(sampleTripPlan, "/api/trips?from=40.753596%2C-73.983233&to=601");
  assert.deepEqual(result, sampleTripPlan);
});

test("parseTrips allows null longestWait and null wait stationName", () => {
  const journeyWithoutWait = {
    ...sampleTripPlan.journeys[0],
    longestWait: null,
  };
  const journeyWaitingAtOwnPlace = {
    ...sampleTripPlan.journeys[0],
    longestWait: {
      ...sampleTripPlan.journeys[0].longestWait,
      stationName: null,
    },
  };
  const plan = {
    ...sampleTripPlan,
    journeys: [journeyWithoutWait, journeyWaitingAtOwnPlace],
  };
  const result = parseTrips(plan);
  assert.equal(result.journeys[0].longestWait, null);
  assert.equal(result.journeys[1].longestWait?.stationName, null);
});

test("parsePlaces rejects a missing required field with its path", () => {
  const badPlace = { ...samplePlaces.places[0], label: undefined };
  const badPlaces = { places: [badPlace] };
  assert.throws(
    () => parsePlaces(badPlaces),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/places.places[0].label: expected a string");
      return true;
    },
  );
});

test("parsePlaces rejects a wrong field type with its path", () => {
  const badPlace = { ...samplePlaces.places[0], latitude: "40.753596" };
  const badPlaces = { places: [badPlace] };
  assert.throws(
    () => parsePlaces(badPlaces),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/places.places[0].latitude: expected a number");
      return true;
    },
  );
});

test("parseTrips rejects a missing required field with its path", () => {
  const rideLeg = sampleTripPlan.journeys[0].legs[1];
  const badStop = { ...rideLeg.stops[0], time: undefined };
  const badRideLeg = { ...rideLeg, stops: [badStop, rideLeg.stops[1]] };
  const badJourney = {
    ...sampleTripPlan.journeys[0],
    legs: [sampleTripPlan.journeys[0].legs[0], badRideLeg],
  };
  const badPlan = { ...sampleTripPlan, journeys: [badJourney] };
  assert.throws(
    () => parseTrips(badPlan),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(
        error.message,
        "/api/trips.journeys[0].legs[1].stops[0].time: expected a string",
      );
      return true;
    },
  );
});

test("parseTrips rejects a wrong field type with its path", () => {
  const badJourney = { ...sampleTripPlan.journeys[0], rides: "1" };
  const badPlan = { ...sampleTripPlan, journeys: [badJourney] };
  assert.throws(
    () => parseTrips(badPlan, "/api/trips?from=611&to=601"),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(
        error.message,
        "/api/trips?from=611&to=601.journeys[0].rides: expected a number",
      );
      return true;
    },
  );
});

test("parseTrips rejects an unknown leg type", () => {
  const badLeg = { ...sampleTripPlan.journeys[0].legs[0], type: "BUS" };
  const badJourney = {
    ...sampleTripPlan.journeys[0],
    legs: [badLeg, sampleTripPlan.journeys[0].legs[1]],
  };
  const badPlan = { ...sampleTripPlan, journeys: [badJourney] };
  assert.throws(
    () => parseTrips(badPlan),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, '/api/trips.journeys[0].legs[0].type: expected "WALK" or "RIDE"');
      return true;
    },
  );
});

test("parseTrips rejects a missing longestWait", () => {
  const badJourney = { ...sampleTripPlan.journeys[0], longestWait: undefined };
  const badPlan = { ...sampleTripPlan, journeys: [badJourney] };
  assert.throws(
    () => parseTrips(badPlan),
    (error: unknown) => {
      assert.ok(error instanceof ApiDataError);
      assert.equal(error.message, "/api/trips.journeys[0].longestWait: expected an object");
      return true;
    },
  );
});
