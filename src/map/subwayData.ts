import type { Complex, Line } from "../api/types.ts";
import { toWorld } from "./webMercator.ts";
import type { Bounds, Coordinates, Point } from "./webMercator.ts";

export function stationPositions(complexes: Complex[]): Map<string, Point> {
  const positions = new Map<string, Point>();
  for (const complex of complexes) {
    for (const station of complex.stations) {
      positions.set(station.stationId, toWorld(station));
    }
  }
  return positions;
}

export function coordinateBounds(coordinates: Coordinates[]): Bounds | null {
  if (coordinates.length === 0) {
    return null;
  }
  let west = coordinates[0].longitude;
  let east = west;
  let south = coordinates[0].latitude;
  let north = south;
  for (const point of coordinates) {
    west = Math.min(west, point.longitude);
    east = Math.max(east, point.longitude);
    south = Math.min(south, point.latitude);
    north = Math.max(north, point.latitude);
  }
  return { west, east, south, north };
}

export function routeBounds(routeId: string, lines: Line[], complexes: Complex[]): Bounds | null {
  const stationIds = new Set<string>();
  for (const line of lines) {
    if (line.routeId === routeId) {
      for (const path of line.paths) {
        for (const stationId of path) {
          stationIds.add(stationId);
        }
      }
    }
  }
  const coordinates: Coordinates[] = [];
  for (const complex of complexes) {
    for (const station of complex.stations) {
      if (stationIds.has(station.stationId)) {
        coordinates.push(station);
      }
    }
  }
  return coordinateBounds(coordinates);
}
