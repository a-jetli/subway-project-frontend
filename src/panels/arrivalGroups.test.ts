import assert from "node:assert/strict";
import { test } from "node:test";
import type { Arrival, Direction, Line, TimeSource } from "../api/types.ts";
import {
  buildPathsByRouteId,
  groupArrivals,
  platformSignLabel,
  prepareArrivalGroups,
  selectArrivalGroups,
} from "./arrivalGroups.ts";

function makeArrival(
  routeId: string,
  direction: Direction,
  directionLabel: string | null,
  headsign: string,
  time: string,
  source: TimeSource,
  tripId: string,
  options?: { lastStationId?: string | null; platformId?: string; departureTime?: string },
): Arrival {
  let suffix = "S";
  if (direction === "NORTH") {
    suffix = "N";
  }
  let lastStationId: string | null = null;
  if (options !== undefined && options.lastStationId !== undefined) {
    lastStationId = options.lastStationId;
  }
  let platformId = `${routeId}01${suffix}`;
  if (options !== undefined && options.platformId !== undefined) {
    platformId = options.platformId;
  }
  let departureTime = time;
  if (options !== undefined && options.departureTime !== undefined) {
    departureTime = options.departureTime;
  }
  return {
    routeId,
    direction,
    directionLabel,
    headsign,
    lastStationId,
    platformId,
    time,
    departureTime,
    source,
    tripId,
    delaySeconds: null,
  };
}

test("platformSignLabel uses directionLabel when present and falls back to headsign", () => {
  assert.equal(platformSignLabel("Uptown", "Van Cortlandt Park-242 St", "NORTH"), "Uptown");
  assert.equal(platformSignLabel(null, "Flushing-Main St", "NORTH"), "toward Flushing-Main St");
  assert.equal(platformSignLabel("  ", "", "SOUTH"), "Southbound");
});

test("groupArrivals groups by route and platform sign, keeps two times, and sorts by soonest", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const arrivals: Arrival[] = [
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:47:00Z", "LIVE", "t1", {
      lastStationId: "142",
      platformId: "127S",
    }),
    makeArrival("2", "NORTH", "Uptown", "Wakefield-241 St", "2026-12-04T13:42:00Z", "LIVE", "t2", {
      lastStationId: "201",
      platformId: "229N",
    }),
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:44:00Z", "SCHEDULED", "t3", {
      lastStationId: "142",
      platformId: "127S",
    }),
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:52:00Z", "UNASSIGNED", "t4", {
      lastStationId: "142",
      platformId: "127S",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs);
  assert.equal(result.groups.length, 2);

  assert.equal(result.groups[0].routeId, "2");
  assert.equal(result.groups[0].platformSign, "Uptown");
  assert.equal(result.groups[0].showBranchEnd, false);
  assert.equal(result.groups[0].arrivals.length, 1);

  assert.equal(result.groups[1].routeId, "1");
  assert.equal(result.groups[1].platformSign, "Downtown");
  assert.equal(result.groups[1].showBranchEnd, false);
  assert.equal(result.groups[1].arrivals.length, 2);
  assert.equal(result.groups[1].arrivals[0].arrival.tripId, "t3");
  assert.equal(result.groups[1].arrivals[1].arrival.tripId, "t1");

  // t4 was the 3rd arrival and dropped, so unassigned should not be marked as shown.
  assert.deepEqual(result.shownSources, {
    live: true,
    scheduled: true,
    unassigned: false,
  });
});

test("groupArrivals keeps a train until it departs, even long after it arrived, and tracks unassigned", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const arrivals: Arrival[] = [
    makeArrival("N", "NORTH", "Queens", "Astoria", "2026-12-04T13:39:00Z", "LIVE", "already-left", {
      lastStationId: "R01",
      platformId: "R16N",
      departureTime: "2026-12-04T13:40:30Z",
    }),
    makeArrival("N", "NORTH", "Queens", "Astoria", "2026-12-04T13:39:00Z", "LIVE", "at-platform", {
      lastStationId: "R01",
      platformId: "R16N",
      departureTime: "2026-12-04T13:41:30Z",
    }),
    makeArrival("N", "NORTH", "Queens", "Astoria", "2026-12-04T13:49:00Z", "UNASSIGNED", "planned", {
      lastStationId: "R01",
      platformId: "R16N",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].arrivals.length, 2);
  assert.equal(result.groups[0].arrivals[0].arrival.tripId, "at-platform");
  assert.equal(result.groups[0].arrivals[1].arrival.tripId, "planned");
  assert.deepEqual(result.shownSources, {
    live: true,
    scheduled: false,
    unassigned: true,
  });
});

test("groupArrivals splits A train branches into separate rows with branch names", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const lines: Line[] = [
    {
      routeId: "A",
      paths: [
        ["A02", "A38", "A55", "A65"],
        ["A02", "A38", "A55", "H04", "H11"],
        ["A02", "A38", "A55", "H04", "H15"],
      ],
    },
  ];
  const stationNames = new Map<string, string>([
    ["A65", "Ozone Park-Lefferts Blvd"],
    ["H11", "Far Rockaway-Mott Av"],
    ["H15", "Rockaway Park-Beach 116 St"],
  ]);
  const arrivals: Arrival[] = [
    makeArrival("A", "SOUTH", "Brooklyn", "Ozone Park-Lefferts Blvd", "2026-12-04T13:45:00Z", "LIVE", "lefferts", {
      lastStationId: "A65",
      platformId: "A38S",
    }),
    makeArrival("A", "SOUTH", "Brooklyn", "Rockaway Park-Beach 116 St", "2026-12-04T13:50:00Z", "LIVE", "rockaway-park", {
      lastStationId: "H15",
      platformId: "A38S",
    }),
    makeArrival("A", "SOUTH", "Brooklyn", "Far Rockaway-Mott Av", "2026-12-04T13:47:00Z", "LIVE", "far-rockaway", {
      lastStationId: "H11",
      platformId: "A38S",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs, lines, stationNames);
  assert.equal(result.groups.length, 3);

  assert.equal(result.groups[0].branchEndName, "Ozone Park-Lefferts Blvd");
  assert.equal(result.groups[0].showBranchEnd, true);
  assert.equal(result.groups[0].arrivals[0].earlyEndName, null);

  assert.equal(result.groups[1].branchEndName, "Far Rockaway-Mott Av");
  assert.equal(result.groups[1].showBranchEnd, true);
  assert.equal(result.groups[1].arrivals[0].earlyEndName, null);

  assert.equal(result.groups[2].branchEndName, "Rockaway Park-Beach 116 St");
  assert.equal(result.groups[2].showBranchEnd, true);
  assert.equal(result.groups[2].arrivals[0].earlyEndName, null);
});

test("groupArrivals keeps an early-ending train in its branch row and marks it early", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const lines: Line[] = [
    {
      routeId: "3",
      paths: [["301", "229", "250", "257"]],
    },
  ];
  const stationNames = new Map<string, string>([
    ["250", "Crown Hts-Utica Av"],
    ["257", "New Lots Av"],
  ]);
  const arrivals: Arrival[] = [
    makeArrival("3", "SOUTH", "Brooklyn", "New Lots Av", "2026-12-04T13:45:00Z", "LIVE", "full-run", {
      lastStationId: "257",
      platformId: "229S",
    }),
    makeArrival("3", "SOUTH", "Brooklyn", "Crown Hts-Utica Av", "2026-12-04T13:51:00Z", "LIVE", "short-run", {
      lastStationId: "250",
      platformId: "229S",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs, lines, stationNames);
  assert.equal(result.groups.length, 1);

  const group = result.groups[0];
  assert.equal(group.branchEndName, "New Lots Av");
  assert.equal(group.showBranchEnd, true);
  assert.equal(group.arrivals.length, 2);
  assert.equal(group.arrivals[0].arrival.tripId, "full-run");
  assert.equal(group.arrivals[0].earlyEndName, null);
  assert.equal(group.arrivals[1].arrival.tripId, "short-run");
  assert.equal(group.arrivals[1].earlyEndName, "Crown Hts-Utica Av");
});

test("groupArrivals marks a short turn early even when it has its own path", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  // The 4 to Utica skips stops the full run makes, so /api/lines keeps it as a separate path.
  const lines: Line[] = [
    {
      routeId: "4",
      paths: [
        ["401", "229", "239", "250", "257"],
        ["401", "229", "250"],
      ],
    },
  ];
  const stationNames = new Map<string, string>([
    ["250", "Crown Hts-Utica Av"],
    ["257", "New Lots Av"],
  ]);
  const arrivals: Arrival[] = [
    makeArrival("4", "SOUTH", "Downtown", "New Lots Av", "2026-12-04T13:45:00Z", "LIVE", "full-run", {
      lastStationId: "257",
      platformId: "229S",
    }),
    makeArrival("4", "SOUTH", "Downtown", "Crown Hts-Utica Av", "2026-12-04T13:51:00Z", "LIVE", "short-run", {
      lastStationId: "250",
      platformId: "229S",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs, lines, stationNames);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].branchEndName, "New Lots Av");
  assert.equal(result.groups[0].arrivals[1].earlyEndName, "Crown Hts-Utica Av");
});

test("groupArrivals gives a train ending before a split its own row without marking it early", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const lines: Line[] = [
    {
      routeId: "A",
      paths: [
        ["A02", "A38", "A55", "A65"],
        ["A02", "A38", "A55", "H11"],
      ],
    },
  ];
  const stationNames = new Map<string, string>([
    ["A55", "Euclid Av"],
    ["H11", "Far Rockaway-Mott Av"],
  ]);
  const arrivals: Arrival[] = [
    makeArrival("A", "SOUTH", "Brooklyn", "Euclid Av", "2026-12-04T13:44:00Z", "LIVE", "euclid", {
      lastStationId: "A55",
      platformId: "A38S",
    }),
    makeArrival("A", "SOUTH", "Brooklyn", "Far Rockaway-Mott Av", "2026-12-04T13:49:00Z", "LIVE", "far-rockaway", {
      lastStationId: "H11",
      platformId: "A38S",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs, lines, stationNames);
  assert.equal(result.groups.length, 2);

  assert.equal(result.groups[0].branchEndName, "Euclid Av");
  assert.equal(result.groups[0].showBranchEnd, true);
  assert.equal(result.groups[0].arrivals[0].earlyEndName, null);

  assert.equal(result.groups[1].branchEndName, "Far Rockaway-Mott Av");
  assert.equal(result.groups[1].showBranchEnd, true);
  assert.equal(result.groups[1].arrivals[0].earlyEndName, null);
});

test("groupArrivals merges different headsigns that share one lastStationId", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const lines: Line[] = [
    {
      routeId: "E",
      paths: [["G05", "G08", "E01"]],
    },
  ];
  const stationNames = new Map<string, string>([["G05", "Jamaica Center-York College"]]);
  const arrivals: Arrival[] = [
    makeArrival("E", "NORTH", "Queens", "Jamaica Center-York College", "2026-12-04T13:45:00Z", "LIVE", "e1", {
      lastStationId: "G05",
      platformId: "E01N",
    }),
    makeArrival("E", "NORTH", "Queens", "Jamaica Center-Parsons/Archer", "2026-12-04T13:50:00Z", "SCHEDULED", "e2", {
      lastStationId: "G05",
      platformId: "E01N",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs, lines, stationNames);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].branchEndName, "Jamaica Center-York College");
  assert.equal(result.groups[0].showBranchEnd, false);
  assert.equal(result.groups[0].arrivals.length, 2);
  assert.equal(result.groups[0].arrivals[0].earlyEndName, null);
  assert.equal(result.groups[0].arrivals[1].earlyEndName, null);
});

test("groupArrivals falls back to headsign keying when lastStationId is null", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const arrivals: Arrival[] = [
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:44:00Z", "LIVE", "t1", {
      lastStationId: null,
      platformId: "127S",
    }),
    makeArrival("1", "SOUTH", "Downtown", "South Ferry", "2026-12-04T13:51:00Z", "LIVE", "t2", {
      lastStationId: null,
      platformId: "127S",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].branchEndName, "South Ferry");
  assert.equal(result.groups[0].showBranchEnd, false);
  assert.equal(result.groups[0].arrivals.length, 2);
  assert.equal(result.groups[0].arrivals[0].earlyEndName, null);
  assert.equal(result.groups[0].arrivals[1].earlyEndName, null);
});

test("groupArrivals reverses southbound paths for northbound early-ending trains", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  const lines: Line[] = [
    {
      routeId: "3",
      paths: [["301", "127", "229", "257"]],
    },
  ];
  const stationNames = new Map<string, string>([
    ["301", "Harlem-148 St"],
    ["127", "Times Sq-42 St"],
  ]);
  const arrivals: Arrival[] = [
    makeArrival("3", "NORTH", "Uptown", "Times Sq-42 St", "2026-12-04T13:46:00Z", "LIVE", "north-short", {
      lastStationId: "127",
      platformId: "229N",
    }),
  ];

  const result = groupArrivals(arrivals, nowMs, lines, stationNames);
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].branchEndName, "Harlem-148 St");
  assert.equal(result.groups[0].showBranchEnd, true);
  assert.equal(result.groups[0].arrivals[0].earlyEndName, "Times Sq-42 St");
});

test("selectArrivalGroups drops a train the moment its departureTime passes and promotes the next one", () => {
  const lines: Line[] = [
    {
      routeId: "A",
      paths: [
        ["A02", "A38", "A55", "A65"],
        ["A02", "A38", "A55", "H11"],
      ],
    },
  ];
  const stationNames = new Map<string, string>([
    ["A65", "Ozone Park-Lefferts Blvd"],
    ["H11", "Far Rockaway-Mott Av"],
  ]);
  const arrivals: Arrival[] = [
    makeArrival("A", "SOUTH", "Brooklyn", "Ozone Park-Lefferts Blvd", "2026-12-04T13:41:00Z", "LIVE", "lefferts-1", {
      lastStationId: "A65",
      platformId: "A38S",
      departureTime: "2026-12-04T13:41:30Z",
    }),
    makeArrival("A", "SOUTH", "Brooklyn", "Far Rockaway-Mott Av", "2026-12-04T13:42:00Z", "LIVE", "rockaway-1", {
      lastStationId: "H11",
      platformId: "A38S",
      departureTime: "2026-12-04T13:42:00Z",
    }),
    makeArrival("A", "SOUTH", "Brooklyn", "Far Rockaway-Mott Av", "2026-12-04T13:45:00Z", "SCHEDULED", "rockaway-2", {
      lastStationId: "H11",
      platformId: "A38S",
      departureTime: "2026-12-04T13:45:00Z",
    }),
    makeArrival("A", "SOUTH", "Brooklyn", "Far Rockaway-Mott Av", "2026-12-04T13:49:00Z", "UNASSIGNED", "rockaway-3", {
      lastStationId: "H11",
      platformId: "A38S",
      departureTime: "2026-12-04T13:49:00Z",
    }),
  ];

  const pathsByRouteId = buildPathsByRouteId(lines);
  const prepared = prepareArrivalGroups(arrivals, pathsByRouteId, stationNames);

  // At the exact departure second, lefferts-1 is still boardable, so both branch rows show.
  const atDeparture = Date.parse("2026-12-04T13:41:30Z");
  const whileBoarding = selectArrivalGroups(prepared, atDeparture);
  assert.equal(whileBoarding.groups.length, 2);
  assert.equal(whileBoarding.groups[0].arrivals[0].arrival.tripId, "lefferts-1");
  assert.equal(whileBoarding.groups[1].showBranchEnd, true);
  assert.deepEqual(whileBoarding, groupArrivals(arrivals, atDeparture, lines, stationNames));

  // One second later, lefferts-1 disappears, leaving one branch row without a branch subtitle.
  const afterLeffertsLeft = Date.parse("2026-12-04T13:41:31Z");
  const oneBranchLeft = selectArrivalGroups(prepared, afterLeffertsLeft);
  assert.equal(oneBranchLeft.groups.length, 1);
  assert.equal(oneBranchLeft.groups[0].showBranchEnd, false);
  assert.equal(oneBranchLeft.groups[0].arrivals[0].arrival.tripId, "rockaway-1");
  assert.equal(oneBranchLeft.groups[0].arrivals[1].arrival.tripId, "rockaway-2");
  assert.deepEqual(oneBranchLeft.shownSources, { live: true, scheduled: true, unassigned: false });
  assert.deepEqual(oneBranchLeft, groupArrivals(arrivals, afterLeffertsLeft, lines, stationNames));

  // After rockaway-1 leaves, rockaway-3 moves into the second slot and turns on unassigned.
  const afterRockaway1Left = Date.parse("2026-12-04T13:42:01Z");
  const promoted = selectArrivalGroups(prepared, afterRockaway1Left);
  assert.equal(promoted.groups.length, 1);
  assert.equal(promoted.groups[0].arrivals[0].arrival.tripId, "rockaway-2");
  assert.equal(promoted.groups[0].arrivals[1].arrival.tripId, "rockaway-3");
  assert.deepEqual(promoted.shownSources, { live: false, scheduled: true, unassigned: true });
  assert.deepEqual(promoted, groupArrivals(arrivals, afterRockaway1Left, lines, stationNames));
});
