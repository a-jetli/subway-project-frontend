import assert from "node:assert/strict";
import test from "node:test";
import { colorFamilies, trackKey } from "./families.ts";
import { assignLanes } from "./lanes.ts";

test("same-color local and express share one path and focus follows the local track", () => {
  const families = colorFamilies([
    { routeId: "1", paths: [["a", "b", "c", "d"]] },
    { routeId: "2", paths: [["d", "a"]] },
    { routeId: "A", paths: [["a", "b", "c"]] },
  ]);
  assert.equal(families.length, 2);
  const red = families[0];
  assert.deepEqual(red.line.paths, [["a", "b", "c", "d"], ["d", "c", "b", "a"]]);
  assert.deepEqual(red.routeSegments.get("2"), new Set(["c:d", "b:c", "a:b"]));
  assert.equal(red.routeSegments.get("2")!.has(trackKey("a", "d")), false);
  const positions = new Map([
    ["a", { x: 0, y: 0 }], ["b", { x: 10, y: 0 }],
    ["c", { x: 20, y: 0 }], ["d", { x: 30, y: 0 }],
  ]);
  const layout = assignLanes(families.map((family) => family.line), positions);
  assert.equal(layout.segments[0].lanes.length, 2);
  assert.equal(layout.segments.length, 3);
});

test("a separate branch stays when no local path connects its endpoints", () => {
  const [family] = colorFamilies([
    { routeId: "4", paths: [["a", "b", "c"]] },
    { routeId: "5", paths: [["b", "d"]] },
  ]);
  assert.deepEqual(family.line.paths, [["a", "b", "c"], ["b", "d"]]);
});

test("a local alternative also expands shortcuts inside its own path", () => {
  const [family] = colorFamilies([
    { routeId: "1", paths: [["a", "d"]] },
    { routeId: "2", paths: [["a", "b", "d"]] },
    { routeId: "3", paths: [["b", "c", "d"]] },
  ]);
  assert.deepEqual(family.line.paths[0], ["a", "b", "c", "d"]);
  assert.deepEqual(family.routeSegments.get("1"), new Set(["a:b", "b:c", "c:d"]));
});

test("an express follows another family's local stops rather than cutting across the track", () => {
  const families = colorFamilies([
    { routeId: "B", paths: [["D31", "D35", "D39"]] },
    { routeId: "Q", paths: [["D31", "D32", "D33", "D34", "D35", "D37", "D38", "D39"]] },
  ]);
  assert.deepEqual(families[0].line.paths[0], ["D31", "D32", "D33", "D34", "D35", "D37", "D38", "D39"]);
  assert.equal(families[0].line.routeId, families[0].key);
  assert.notEqual(families[0].key, families[0].color);
});
