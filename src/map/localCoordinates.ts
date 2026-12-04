import { toWorld } from "./webMercator.ts";
import type { Point } from "./webMercator.ts";

export const MAP_ORIGIN = toWorld({ latitude: 40.7, longitude: -74 });

export function localPoint(world: Point): Point {
  return { x: world.x - MAP_ORIGIN.x, y: world.y - MAP_ORIGIN.y };
}
