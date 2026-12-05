import type { Complex } from "../api/types.ts";
import type { ColorFamily } from "./families.ts";
import { lineColor } from "../lineColors.ts";
import { localPoint } from "./localCoordinates.ts";
import { mapSizes } from "./mapSizes.ts";
import { toWorld } from "./webMercator.ts";
import type { Point } from "./webMercator.ts";

export type MapStation = {
  stationId: string;
  complexId: string;
  groupId: string;
  name: string;
  point: Point;
  // Routes stopping at this station itself, and at the whole complex. Focus uses the first,
  // so another platform of the same complex never lights up as a stop of the focused line.
  routeIds: string[];
  complexRouteIds: string[];
  familyCount: number;
  majorJunction: boolean;
  // 0 ordinary stop, 1 transfer between colors, 2 major junction (mapSizes.DOT_TO_LINE).
  sizeClass: number;
  // The complex's station served by the most colors. Only it carries the complex's label,
  // and only it shows when the complex is reduced to one dot.
  mainStation: boolean;
};
export type Label = { station: MapStation; x: number; y: number; width: number; height: number };

// Camera scales (see mapSizes.CITY_SCALE): below ALL_DOTS_SCALE only major junctions show.
export const ALL_DOTS_SCALE = 0.04;
export const TRANSFER_LABEL_SCALE = 0.08;
export const ALL_LABELS_SCALE = 0.3;

export function junctionComplexIds(families: ColorFamily[], complexes: Complex[]): Set<string> {
  const stationComplexes = new Map<string, string>();
  for (const complex of complexes) {
    for (const station of complex.stations) {
      stationComplexes.set(station.stationId, complex.complexId);
    }
  }
  const neighbors = new Map<string, Map<string, Set<string>>>();
  for (const family of families) {
    for (const path of family.line.paths) {
      for (let index = 1; index < path.length; index += 1) {
        const from = stationComplexes.get(path[index - 1]);
        const to = stationComplexes.get(path[index]);
        if (from === undefined || to === undefined || from === to) {
          continue;
        }
        for (const [first, second] of [[from, to], [to, from]]) {
          const byFamily = neighbors.get(first) ?? new Map<string, Set<string>>();
          const connected = byFamily.get(family.key) ?? new Set<string>();
          connected.add(second);
          byFamily.set(family.key, connected);
          neighbors.set(first, byFamily);
        }
      }
    }
  }
  const junctions = new Set<string>();
  for (const [complexId, byFamily] of neighbors) {
    const signatures = new Set<string>();
    for (const connected of byFamily.values()) {
      signatures.add([...connected].sort().join(","));
    }
    if (signatures.size > 1) {
      junctions.add(complexId);
    }
  }
  return junctions;
}

function familiesOf(routeIds: string[]): Set<string> {
  const colors = new Set<string>();
  for (const routeId of routeIds) {
    colors.add(lineColor(routeId));
  }
  return colors;
}

function mainStationId(complex: Complex): string {
  let bestId = complex.stations[0].stationId;
  let bestCount = -1;
  for (const station of complex.stations) {
    const count = familiesOf(station.routeIds).size;
    const isBetter = count > bestCount || (count === bestCount && station.stationId < bestId);
    if (isBetter) {
      bestId = station.stationId;
      bestCount = count;
    }
  }
  return bestId;
}

function sizeClassOf(familyCount: number, majorJunction: boolean): number {
  if (majorJunction) {
    return 2;
  }
  if (familyCount >= 2) {
    return 1;
  }
  return 0;
}

export function mapStations(complexes: Complex[], junctions: ReadonlySet<string>): MapStation[] {
  const result: MapStation[] = [];
  for (const complex of complexes) {
    const familyCount = familiesOf(complex.routeIds).size;
    const majorJunction = familyCount >= 3 && junctions.has(complex.complexId);
    const mainId = mainStationId(complex);
    for (const station of complex.stations) {
      result.push({
        stationId: station.stationId,
        complexId: complex.complexId,
        groupId: complex.groupId,
        name: complex.name,
        // Always the station's own position, so a dot sits on the line that stops there.
        point: localPoint(toWorld(station)),
        routeIds: station.routeIds,
        complexRouteIds: complex.routeIds,
        familyCount,
        majorJunction,
        sizeClass: sizeClassOf(familyCount, majorJunction),
        mainStation: station.stationId === mainId,
      });
    }
  }
  return result;
}

function isOnFocusedLine(station: MapStation, focusedRouteId: string | null): boolean {
  return focusedRouteId !== null && station.routeIds.includes(focusedRouteId);
}

export function isDotVisible(station: MapStation, scale: number, focusedRouteId: string | null): boolean {
  if (isOnFocusedLine(station, focusedRouteId)) {
    return true;
  }
  if (scale >= ALL_DOTS_SCALE) {
    return true;
  }
  return station.majorJunction && station.mainStation;
}

// With a line focused, a complex's label goes on its station that the line stops at;
// otherwise on its main station. placeLabels keeps one label per complex.
export function isLabelVisible(station: MapStation, scale: number, focusedRouteId: string | null): boolean {
  if (focusedRouteId !== null) {
    return isOnFocusedLine(station, focusedRouteId);
  }
  if (!station.mainStation) {
    return false;
  }
  if (scale >= ALL_LABELS_SCALE) {
    return true;
  }
  if (scale >= TRANSFER_LABEL_SCALE) {
    return station.familyCount >= 2;
  }
  return station.majorJunction;
}

export function visibleStations(stations: MapStation[], scale: number, focusedRouteId: string | null): MapStation[] {
  const result: MapStation[] = [];
  for (const station of stations) {
    if (isDotVisible(station, scale, focusedRouteId)) {
      result.push(station);
    }
  }
  return result;
}

export function visibleComplexes(stations: MapStation[], scale: number, focusedRouteId: string | null): MapStation[] {
  const seen = new Set<string>();
  const complexes: MapStation[] = [];
  for (const station of visibleStations(stations, scale, focusedRouteId)) {
    if (seen.has(station.complexId)) {
      continue;
    }
    seen.add(station.complexId);
    complexes.push(station);
  }
  complexes.sort((first, second) => {
    const firstFocused = isOnFocusedLine(first, focusedRouteId);
    const secondFocused = isOnFocusedLine(second, focusedRouteId);
    if (firstFocused !== secondFocused) {
      if (firstFocused) {
        return -1;
      }
      return 1;
    }
    const nameOrder = first.name.localeCompare(second.name);
    if (nameOrder !== 0) {
      return nameOrder;
    }
    return first.complexId.localeCompare(second.complexId);
  });
  return complexes;
}

function overlaps(first: Label, second: Label): boolean {
  const apartSideways = first.x >= second.x + second.width || second.x >= first.x + first.width;
  const apartVertically = first.y >= second.y + second.height || second.y >= first.y + first.height;
  return !apartSideways && !apartVertically;
}

function labelPriority(first: MapStation, second: MapStation): number {
  if (first.familyCount !== second.familyCount) {
    return second.familyCount - first.familyCount;
  }
  return first.complexId.localeCompare(second.complexId);
}

// Text width in em for map labels (now Fira Sans 600). These constants were measured for the
// old font (Atkinson Hyperlegible Next 600) over all 445 station names (2026-12-04): 0.54em per
// character plus 0.4em covered every name.
const CHARACTER_WIDTH = 0.54;
const TEXT_WIDTH_EXTRA = 0.4;
// A complex's name joins its stations' names with " / " ("Times Sq-42 St / 42 St-Port
// Authority Bus Terminal"). A long one shows only its first part on the map, so it fits on a
// phone; a short one like "14 St / 6 Av" stays whole, since "14 St" alone is ambiguous.
// The station board always shows the full name.
const LONG_LABEL = 24;

export function mapLabelName(name: string): string {
  if (name.length <= LONG_LABEL) {
    return name;
  }
  const parts = name.split(" / ");
  return parts[0];
}

export function labelTextWidth(name: string): number {
  return name.length * CHARACTER_WIDTH + TEXT_WIDTH_EXTRA;
}
// Labels are placed once per quarter-zoom step; checking at the step's largest scale
// keeps them apart until the next step.
const STEP_MARGIN = 2 ** (1 / 8);

export function labelOffset(station: MapStation, scale: number, focusedRouteId: string | null): number {
  const sizes = mapSizes(scale, isOnFocusedLine(station, focusedRouteId));
  return sizes.dotRadii[station.sizeClass] + sizes.dotOutline + 4;
}

export function placeLabels(stations: MapStation[], scale: number, focusedRouteId: string | null): Label[] {
  const candidates: MapStation[] = [];
  const labelledComplexes = new Set<string>();
  for (const station of stations) {
    if (labelledComplexes.has(station.complexId)) {
      continue;
    }
    if (isLabelVisible(station, scale, focusedRouteId)) {
      candidates.push(station);
      labelledComplexes.add(station.complexId);
    }
  }
  candidates.sort(labelPriority);
  const largestScale = scale * STEP_MARGIN;
  const smallestScale = scale / STEP_MARGIN;
  const labels: Label[] = [];
  for (const station of candidates) {
    const sizes = mapSizes(largestScale, isOnFocusedLine(station, focusedRouteId));
    const fontSize = sizes.labelSize / smallestScale;
    const offset = labelOffset(station, largestScale, focusedRouteId) / smallestScale;
    const textHeight = fontSize * 1.3;
    const candidate: Label = {
      station,
      x: station.point.x,
      y: station.point.y - textHeight / 2,
      width: offset + labelTextWidth(mapLabelName(station.name)) * fontSize,
      height: textHeight,
    };
    let occupied = false;
    for (const label of labels) {
      if (overlaps(candidate, label)) {
        occupied = true;
        break;
      }
    }
    if (!occupied) {
      labels.push(candidate);
    }
  }
  return labels;
}

// How far from a dot's center (screen pixels) a tap still selects it. The map draws an
// invisible ring this size to catch the tap, and nearestStation uses it to pick the
// station. Generous on purpose: a dot is only a few pixels wide, and fingers are not.
export function stationHitRadius(dotRadius: number): number {
  return Math.max(18, dotRadius + 12);
}

export function nearestStation(stations: MapStation[], point: Point, scale: number, focusedRouteId: string | null): MapStation | null {
  let closest: MapStation | null = null;
  let shortest = Infinity;
  for (const station of stations) {
    const sizes = mapSizes(scale, isOnFocusedLine(station, focusedRouteId));
    const radius = sizes.dotRadii[station.sizeClass];
    const tolerance = stationHitRadius(radius) / scale;
    const distance = Math.hypot(point.x - station.point.x, point.y - station.point.y);
    if (distance <= tolerance && distance < shortest) {
      closest = station;
      shortest = distance;
    }
  }
  return closest;
}
