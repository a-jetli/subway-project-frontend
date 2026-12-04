import test from "node:test";
import assert from "node:assert/strict";
import { laneAtRow, stripLayout } from "./lineStrip.ts";

function rowNames(line: { routeId: string; paths: string[][] }): string[] {
  const names: string[] = [];
  for (const row of stripLayout(line).rows) {
    names.push(`${row.stationId}@${row.lane}`);
  }
  return names;
}

test("an express path that skips stops adds no rows and no extra track", () => {
  const line = { routeId: "X", paths: [["a", "b", "c", "d"], ["a", "d"]] };
  const layout = stripLayout(line);
  assert.deepEqual(rowNames(line), ["a@0", "b@0", "c@0", "d@0"]);
  assert.equal(layout.edges.length, 3);
});

test("a short branch forks off as a prong right after the split", () => {
  const line = { routeId: "X", paths: [["a", "b", "c", "d", "e"], ["a", "b", "x", "y"]] };
  const layout = stripLayout(line);
  assert.deepEqual(rowNames(line), ["a@0", "b@0", "x@1", "y@1", "c@0", "d@0", "e@0"]);
  assert.equal(layout.laneCount, 2);
  // The main line runs straight past the branch's rows.
  assert.ok(layout.edges.some((edge) => edge.fromRow === 1 && edge.toRow === 4 && edge.toLane === 0));
  assert.ok(layout.edges.some((edge) => edge.fromRow === 1 && edge.toRow === 2 && edge.toLane === 1));
});

test("a branch that starts elsewhere merges in right before the shared stop", () => {
  const line = { routeId: "X", paths: [["a", "b", "c", "m", "z"], ["p", "q", "m", "z"]] };
  assert.deepEqual(rowNames(line), ["a@0", "b@0", "c@0", "p@1", "q@1", "m@0", "z@0"]);
});

test("a detour that leaves and rejoins the main line keeps its own lane", () => {
  const line = { routeId: "X", paths: [["a", "b", "c", "d", "e", "f"], ["a", "b", "x", "f"]] };
  const layout = stripLayout(line);
  assert.deepEqual(rowNames(line), ["a@0", "b@0", "x@1", "c@0", "d@0", "e@0", "f@0"]);
  assert.ok(layout.edges.some((edge) => edge.fromRow === 2 && edge.toRow === 6 && edge.fromLane === 1));
});

test("a train on a merging track stays in its branch lane until the last row", () => {
  // Branch at row 2, lane 1, merging into row 6, lane 0: the track bends in its last row.
  assert.equal(laneAtRow(2, 1, 6, 0, 4), 1);
  assert.equal(laneAtRow(2, 1, 6, 0, 5.5), 0.5);
  // A split bends in its first row, whichever way the train runs.
  assert.equal(laneAtRow(5, 1, 1, 0, 1.5), 0.5);
  assert.equal(laneAtRow(1, 0, 5, 1, 3), 1);
});

test("the same stop twice in a row adds no track", () => {
  const layout = stripLayout({ routeId: "X", paths: [["a", "b", "b", "c"]] });
  assert.equal(layout.rows.length, 3);
});
