import { toWorld } from "./webMercator.ts";
import type { Bounds, Point } from "./webMercator.ts";

export const CITY_BOUNDS: Bounds = { west: -74.05, south: 40.56, east: -73.70, north: 40.88 };
// The camera center stays inside this box: every station (longitude -74.25 to -73.76,
// latitude 40.51 to 40.90) plus about 2.5 km, so nobody drags the map to Ohio.
// CITY_BOUNDS can't serve here: it leaves out most of Staten Island.
export const SERVICE_AREA: Bounds = { west: -74.28, south: 40.48, east: -73.73, north: 40.93 };
export const FLIGHT_DURATION = 620;
export const MAX_ZOOM = 6;
// Cap one fling frame so a slow frame or backgrounded tab cannot throw the map across the city.
export const MAX_FLING_STEP_MS = 64;

export type Camera = { center: Point; zoom: number };
export type Size = { width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };
export type ZoomLimits = { min: number; max: number };
export type Fling = { camera: Camera; velocity: Point };
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export function clampZoom(zoom: number, limits: ZoomLimits): number {
  return Math.max(limits.min, Math.min(limits.max, zoom));
}

export function screenToWorld(point: Point, camera: Camera, size: Size): Point {
  const x = camera.center.x + (point.x - size.width / 2) / camera.zoom;
  const y = camera.center.y + (point.y - size.height / 2) / camera.zoom;
  return { x, y };
}

export function zoomAroundPoint(camera: Camera, point: Point, zoom: number, size: Size, limits: ZoomLimits): Camera {
  const nextZoom = clampZoom(zoom, limits);
  const anchor = screenToWorld(point, camera, size);
  const x = anchor.x - (point.x - size.width / 2) / nextZoom;
  const y = anchor.y - (point.y - size.height / 2) / nextZoom;
  return { center: { x, y }, zoom: nextZoom };
}

export function panCamera(camera: Camera, movement: Point): Camera {
  const x = camera.center.x - movement.x / camera.zoom;
  const y = camera.center.y - movement.y / camera.zoom;
  return { center: { x, y }, zoom: camera.zoom };
}

export function keepCenterInside(camera: Camera, area: Bounds): Camera {
  const northWest = toWorld({ latitude: area.north, longitude: area.west });
  const southEast = toWorld({ latitude: area.south, longitude: area.east });
  const x = Math.max(northWest.x, Math.min(southEast.x, camera.center.x));
  const y = Math.max(northWest.y, Math.min(southEast.y, camera.center.y));
  return { center: { x, y }, zoom: camera.zoom };
}

export function fitBounds(bounds: Bounds, size: Size, insets = NO_INSETS, padding = 56, limits?: ZoomLimits): Camera {
  const northWest = toWorld({ latitude: bounds.north, longitude: bounds.west });
  const southEast = toWorld({ latitude: bounds.south, longitude: bounds.east });
  const freeWidth = Math.max(1, size.width - insets.left - insets.right - 2 * padding);
  const freeHeight = Math.max(1, size.height - insets.top - insets.bottom - 2 * padding);
  const boundsWidth = Math.max(1, southEast.x - northWest.x);
  const boundsHeight = Math.max(1, southEast.y - northWest.y);
  let zoom = Math.min(freeWidth / boundsWidth, freeHeight / boundsHeight);
  if (limits !== undefined) zoom = clampZoom(zoom, limits);
  const x = (northWest.x + southEast.x) / 2 - (insets.left - insets.right) / (2 * zoom);
  const y = (northWest.y + southEast.y) / 2 - (insets.top - insets.bottom) / (2 * zoom);
  return { center: { x, y }, zoom };
}

// Centers a world point in the free area between panels, at the given zoom.
export function centerOnPoint(point: Point, zoom: number, insets = NO_INSETS): Camera {
  const x = point.x - (insets.left - insets.right) / (2 * zoom);
  const y = point.y - (insets.top - insets.bottom) / (2 * zoom);
  return { center: { x, y }, zoom };
}

export function stepFling(camera: Camera, velocity: Point, elapsed: number): Fling {
  const step = Math.max(0, Math.min(MAX_FLING_STEP_MS, elapsed));
  const frictionRate = -Math.log(0.94) / 16;
  const decay = Math.exp(-frictionRate * step);
  const travelTime = (1 - decay) / frictionRate;
  const movement = { x: velocity.x * travelTime, y: velocity.y * travelTime };
  const nextVelocity = { x: velocity.x * decay, y: velocity.y * decay };
  return { camera: panCamera(camera, movement), velocity: nextVelocity };
}

function easeOutCubic(t: number): number {
  const amount = Math.max(0, Math.min(1, t));
  return 1 - (1 - amount) ** 3;
}

export function flightCamera(start: Camera, end: Camera, elapsed: number, duration = FLIGHT_DURATION): Camera {
  let amount = 1;
  if (duration > 0) {
    amount = Math.max(0, Math.min(1, elapsed / duration));
  }
  if (amount === 0) return start;
  if (amount === 1) return end;
  const eased = easeOutCubic(amount);
  const zoom = Math.exp(Math.log(start.zoom) + (Math.log(end.zoom) - Math.log(start.zoom)) * eased);
  const x = start.center.x + (end.center.x - start.center.x) * eased;
  const y = start.center.y + (end.center.y - start.center.y) * eased;
  return { center: { x, y }, zoom };
}
