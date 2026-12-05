import assert from "node:assert/strict";
import { test } from "node:test";
import type { Complex } from "./api/types.ts";
import {
  buildStationGroups,
  findStationGroup,
  resolveStationGroupId,
} from "./stationGroups.ts";

function makeComplex(
  complexId: string,
  groupId: string,
  name: string,
  routeIds: string[],
  latitude = 40.75,
  longitude = -73.99,
): Complex {
  return {
    complexId,
    groupId,
    name,
    latitude,
    longitude,
    routeIds,
    stations: [],
  };
}

const pennAce = makeComplex("164", "164+318", "34 St-Penn Station", ["A", "C", "E"], 40.752, -73.994);
const penn123 = makeComplex("318", "164+318", "34 St-Penn Station", ["1", "2", "3"], 40.750, -73.990);
const timesSq = makeComplex("611", "611", "Times Sq-42 St", ["1", "2", "3", "7"], 40.755, -73.987);

test("buildStationGroups merges complexes sharing a groupId and averages their position", () => {
  const groups = buildStationGroups([pennAce, timesSq, penn123]);
  assert.equal(groups.length, 2);

  const penn = groups[0];
  assert.equal(penn.groupId, "164+318");
  assert.equal(penn.name, "34 St-Penn Station");
  assert.deepEqual(
    penn.complexes.map((complex) => complex.complexId),
    ["164", "318"],
  );
  assert.deepEqual(penn.routeIds, ["A", "C", "E", "1", "2", "3"]);
  assert.ok(Math.abs(penn.latitude - 40.751) < 1e-9);
  assert.ok(Math.abs(penn.longitude - -73.992) < 1e-9);

  const times = groups[1];
  assert.equal(times.groupId, "611");
  assert.equal(times.complexes.length, 1);
  assert.equal(times.latitude, 40.755);
  assert.equal(times.longitude, -73.987);
});

test("buildStationGroups deduplicates repeated routeIds across member complexes", () => {
  const first = makeComplex("1", "1+2", "Shared", ["A", "C"]);
  const second = makeComplex("2", "1+2", "Shared", ["C", "E"]);
  const groups = buildStationGroups([first, second]);
  assert.deepEqual(groups[0].routeIds, ["A", "C", "E"]);
});

test("resolveStationGroupId matches a groupId directly and resolves an old member complexId", () => {
  const groups = buildStationGroups([pennAce, penn123, timesSq]);
  assert.equal(resolveStationGroupId("164+318", groups), "164+318");
  assert.equal(resolveStationGroupId("318", groups), "164+318");
  assert.equal(resolveStationGroupId("164", groups), "164+318");
  assert.equal(resolveStationGroupId("611", groups), "611");
  assert.equal(resolveStationGroupId("unknown", groups), null);
  assert.equal(resolveStationGroupId(null, groups), null);
});

test("findStationGroup looks up a group only by its groupId", () => {
  const groups = buildStationGroups([pennAce, penn123, timesSq]);
  assert.equal(findStationGroup(groups, "164+318")?.name, "34 St-Penn Station");
  assert.equal(findStationGroup(groups, "318"), null);
  assert.equal(findStationGroup(groups, null), null);
});
