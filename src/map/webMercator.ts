export const TILE_SIZE = 256;
export const WORLD_ZOOM = 16;
const MAX_LATITUDE = 85.05112878;

export type Point = { x: number; y: number };
export type Coordinates = { latitude: number; longitude: number };
export type Bounds = { west: number; south: number; east: number; north: number };
export type Tile = { z: number; x: number; y: number };
export type View = { center: Point; zoom: number; width: number; height: number };

// Fixed world coordinates let tiles and overlays share one transform at every zoom.
export function toWorld(coordinates: Coordinates, zoom = WORLD_ZOOM): Point {
  const latitude = Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, coordinates.latitude));
  const latitudeRadians = latitude * Math.PI / 180;
  const worldSize = TILE_SIZE * 2 ** zoom;
  const x = (coordinates.longitude + 180) / 360 * worldSize;
  const mercatorLatitude = Math.log(Math.tan(Math.PI / 4 + latitudeRadians / 2));
  const y = (1 - mercatorLatitude / Math.PI) / 2 * worldSize;
  return { x, y };
}

export function fromWorld(point: Point, zoom = WORLD_ZOOM): Coordinates {
  const worldSize = TILE_SIZE * 2 ** zoom;
  const longitude = point.x / worldSize * 360 - 180;
  const latitudeRadians = Math.atan(Math.sinh(Math.PI * (1 - 2 * point.y / worldSize)));
  const latitude = latitudeRadians * 180 / Math.PI;
  return { latitude, longitude };
}

export function visibleTiles(view: View, tileZoom: number): Tile[] {
  const tileWorldSize = TILE_SIZE * 2 ** (WORLD_ZOOM - tileZoom);
  const halfWidth = view.width / view.zoom / 2;
  const halfHeight = view.height / view.zoom / 2;
  const lastTile = 2 ** tileZoom - 1;
  const firstX = Math.max(0, Math.floor((view.center.x - halfWidth) / tileWorldSize));
  const lastX = Math.min(lastTile, Math.ceil((view.center.x + halfWidth) / tileWorldSize) - 1);
  const firstY = Math.max(0, Math.floor((view.center.y - halfHeight) / tileWorldSize));
  const lastY = Math.min(lastTile, Math.ceil((view.center.y + halfHeight) / tileWorldSize) - 1);
  const tiles: Tile[] = [];
  for (let y = firstY; y <= lastY; y += 1) {
    for (let x = firstX; x <= lastX; x += 1) {
      tiles.push({ z: tileZoom, x, y });
    }
  }
  return tiles;
}

export function tileKey(tile: Tile): string {
  return `${tile.z}/${tile.x}/${tile.y}`;
}
