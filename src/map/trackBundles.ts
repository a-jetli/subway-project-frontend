import { UNKNOWN_LINE_COLOR, lineColor } from "../lineColors.ts";
import { trackKey } from "./families.ts";
import { offsetPolyline, trackPoints } from "./trackCurves.ts";
import type { TrackCurves } from "./trackCurves.ts";
import type { Point } from "./webMercator.ts";

export type BundleLane = {
  // Station pair in either order; matches travel in both directions.
  stationIds: [string, string];
  // Any route in the color family (for example "N" matches N, Q, R, W; "2" matches 1, 2, 3).
  route: string;
  // Sideways position along the guide in lane widths (multiplied by gap at draw time).
  // Positive shifts to the right of the guide's direction on screen; negative shifts to the left.
  lane: number;
};

export type TrackBundle = {
  name: string;
  // Ordered station IDs whose curves form the shared guide path.
  guide: string[];
  lanes: BundleLane[];
};

export type BundledSegment = {
  points: Point[];
  // Signed offset at the start and end relative to travel direction (0 when anchored on a station dot).
  startOffset: number;
  endOffset: number;
};

// Connectors taper onto a bundle lane over a shared distance (in lane widths) so lanes
// fanning out of the same station dot leave at distinct angles instead of overlapping.
const TAPER_LANES = 2.5;
const OFF_GUIDE_TAPER_RATIO = 0.8;
const MAX_TAPER_SHARE = 0.25;

// Hand-written corridors where neighboring tracks on different station pairs would otherwise
// draw over each other or knot together. Everything not listed here keeps its real curve.
export const TRACK_BUNDLES: readonly TrackBundle[] = [
  {
    name: "Downtown Brooklyn: Fulton St",
    // Borough Hall (2/3) -> Hoyt St -> Nevins St
    guide: ["232", "233", "234"],
    lanes: [
      { stationIds: ["232", "233"], route: "2", lane: -0.5 }, // 2/3: Borough Hall -> Hoyt St
      { stationIds: ["233", "234"], route: "2", lane: -0.5 }, // 2/3: Hoyt St -> Nevins St
      { stationIds: ["423", "234"], route: "4", lane: 0.5 }, // 4/5: Borough Hall -> Nevins St
    ],
  },
  {
    name: "Downtown Brooklyn: Flatbush Av",
    // DeKalb Av -> Nevins St -> Atlantic Av-Barclays Ctr (IRT)
    guide: ["R30", "234", "235"],
    lanes: [
      { stationIds: ["R30", "R31"], route: "N", lane: 2.5 }, // N/R/W: DeKalb Av -> Atlantic Av (4 Av)
      { stationIds: ["R30", "R31"], route: "D", lane: 1.5 }, // D: DeKalb Av -> Atlantic Av (4 Av)
      { stationIds: ["234", "235"], route: "4", lane: 0.5 }, // 4/5: Nevins St -> Atlantic Av (IRT)
      { stationIds: ["234", "235"], route: "2", lane: -0.5 }, // 2/3: Nevins St -> Atlantic Av (IRT)
      { stationIds: ["R30", "D24"], route: "B", lane: -1.5 }, // B: DeKalb Av -> Atlantic Av (Brighton)
      { stationIds: ["R30", "D24"], route: "Q", lane: -2.5 }, // Q: DeKalb Av -> Atlantic Av (Brighton)
    ],
  },
  {
    name: "Downtown Brooklyn: Schermerhorn St / Lafayette Av",
    // Hoyt-Schermerhorn Sts -> Lafayette Av
    guide: ["A42", "A43"],
    lanes: [
      { stationIds: ["A42", "G36"], route: "G", lane: -1 }, // G: Hoyt-Schermerhorn Sts -> Fulton St
      { stationIds: ["A42", "A43"], route: "A", lane: 0 }, // A/C: Hoyt-Schermerhorn Sts -> Lafayette Av
      { stationIds: ["A42", "A43"], route: "F", lane: 1 }, // F: Hoyt-Schermerhorn Sts -> Lafayette Av
    ],
  },
  {
    name: "Manhattan Bridge",
    // Canal St (N/Q) -> DeKalb Av
    guide: ["Q01", "R30"],
    lanes: [
      { stationIds: ["Q01", "R30"], route: "N", lane: 0.5 }, // N/Q: Canal St -> DeKalb Av
      { stationIds: ["D22", "R30"], route: "D", lane: -0.5 }, // B/D: Grand St -> DeKalb Av
    ],
  },
  {
    name: "Lower Manhattan: Lafayette St / Centre St",
    // Canal St (4/5/6) -> Brooklyn Bridge-City Hall
    guide: ["639", "640"],
    lanes: [
      { stationIds: ["639", "640"], route: "4", lane: 0.5 }, // 4/5/6: Canal St -> Brooklyn Bridge-City Hall
      { stationIds: ["M20", "M21"], route: "J", lane: -0.5 }, // J/Z: Canal St -> Chambers St
    ],
  },
  {
    name: "42 St",
    // Times Sq-42 St (7) -> 5 Av -> Grand Central-42 St (7)
    guide: ["725", "724", "723"],
    lanes: [
      { stationIds: ["902", "901"], route: "GS", lane: -1 }, // S: Times Sq-42 St -> Grand Central-42 St
      { stationIds: ["725", "724"], route: "7", lane: 0 }, // 7: Times Sq-42 St -> 5 Av
      { stationIds: ["724", "723"], route: "7", lane: 0 }, // 7: 5 Av -> Grand Central-42 St
    ],
  },
  {
    name: "60 St tunnel / Queensboro Plaza",
    // Lexington Av/59 St -> Queensboro Plaza (N/W, 7) -> 33 St-Rawson St
    guide: ["R11", "R09", "718", "716"],
    lanes: [
      { stationIds: ["R11", "R09"], route: "N", lane: -0.5 }, // N/W: Lexington Av/59 St -> Queensboro Plaza
      { stationIds: ["R11", "G21"], route: "R", lane: 0.5 }, // R: Lexington Av/59 St -> Queens Plaza
      { stationIds: ["718", "716"], route: "7", lane: -0.5 }, // 7: Queensboro Plaza -> 33 St-Rawson St
    ],
  },
];

type BundleMatch = { bundle: TrackBundle; lane: BundleLane };
type PolylineProjection = { edgeIndex: number; fraction: number };

// Color families use keys like "family-N"; trains and trips pass route IDs like "R".
// Mapping both through lineColor matches any route in the same drawn family.
function familyKey(routeId: string): string {
  let id = routeId;
  if (id.startsWith("family-")) {
    id = id.slice("family-".length);
  }
  const color = lineColor(id);
  if (color !== UNKNOWN_LINE_COLOR) {
    return color;
  }
  return id;
}

export function findBundledLane(
  fromStationId: string,
  toStationId: string,
  routeId: string,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): BundleMatch | null {
  const key = trackKey(fromStationId, toStationId);
  const family = familyKey(routeId);
  for (const bundle of bundles) {
    for (const lane of bundle.lanes) {
      const samePair = trackKey(lane.stationIds[0], lane.stationIds[1]) === key;
      if (samePair && familyKey(lane.route) === family) {
        return { bundle, lane };
      }
    }
  }
  return null;
}

function withoutConsecutiveRepeats(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last === undefined || Math.hypot(point.x - last.x, point.y - last.y) > 0.000001) {
      result.push(point);
    }
  }
  return result;
}

function guidePolyline(
  guide: string[],
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
): Point[] | null {
  if (guide.length < 2) {
    return null;
  }
  const points: Point[] = [];
  for (let index = 1; index < guide.length; index += 1) {
    const piece = trackPoints(guide[index - 1], guide[index], curves, positions);
    if (piece === null) {
      return null;
    }
    let start = 0;
    if (points.length > 0) {
      start = 1;
    }
    for (let pointIndex = start; pointIndex < piece.length; pointIndex += 1) {
      points.push(piece[pointIndex]);
    }
  }
  const cleaned = withoutConsecutiveRepeats(points);
  if (cleaned.length < 2) {
    return null;
  }
  return cleaned;
}

function interpolate(from: Point, to: Point, fraction: number): Point {
  return {
    x: from.x + (to.x - from.x) * fraction,
    y: from.y + (to.y - from.y) * fraction,
  };
}

function projectOntoPolyline(point: Point, polyline: Point[]): PolylineProjection {
  let bestEdge = 0;
  let bestFraction = 0;
  let shortestDistance = Infinity;
  for (let index = 0; index < polyline.length - 1; index += 1) {
    const from = polyline[index];
    const to = polyline[index + 1];
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSquared = dx * dx + dy * dy;
    let fraction = 0;
    if (lengthSquared > 0) {
      fraction = Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared));
    }
    const projected = interpolate(from, to, fraction);
    const distance = Math.hypot(point.x - projected.x, point.y - projected.y);
    if (distance < shortestDistance) {
      shortestDistance = distance;
      bestEdge = index;
      bestFraction = fraction;
    }
  }
  return { edgeIndex: bestEdge, fraction: bestFraction };
}

function sliceForward(polyline: Point[], start: PolylineProjection, end: PolylineProjection): Point[] {
  const result: Point[] = [interpolate(polyline[start.edgeIndex], polyline[start.edgeIndex + 1], start.fraction)];
  for (let index = start.edgeIndex + 1; index <= end.edgeIndex; index += 1) {
    result.push(polyline[index]);
  }
  result.push(interpolate(polyline[end.edgeIndex], polyline[end.edgeIndex + 1], end.fraction));
  return withoutConsecutiveRepeats(result);
}

function slicePolyline(
  polyline: Point[],
  start: PolylineProjection,
  end: PolylineProjection,
): { points: Point[]; reversed: boolean } {
  const startLocation = start.edgeIndex + start.fraction;
  const endLocation = end.edgeIndex + end.fraction;
  if (startLocation <= endLocation) {
    return { points: sliceForward(polyline, start, end), reversed: false };
  }
  const forward = sliceForward(polyline, end, start);
  return { points: [...forward].reverse(), reversed: true };
}

function polylineLength(points: Point[]): number {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y);
  }
  return total;
}

function trimStart(points: Point[], distance: number): Point[] {
  if (distance <= 0 || points.length < 2) {
    return points;
  }
  let remaining = distance;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    const edgeLength = Math.hypot(to.x - from.x, to.y - from.y);
    if (remaining < edgeLength) {
      const start = interpolate(from, to, remaining / edgeLength);
      return [start, ...points.slice(index)];
    }
    remaining -= edgeLength;
  }
  return [points[points.length - 1]];
}

function trimEnd(points: Point[], distance: number): Point[] {
  if (distance <= 0 || points.length < 2) {
    return points;
  }
  const reversed = [...points].reverse();
  return trimStart(reversed, distance).reverse();
}

// Off-guide stations always need a connector to reach their dot. Outer lanes entering or leaving
// a guide endpoint also fan smoothly from the dot instead of jumping straight sideways.
function needsConnector(stationId: string, guide: string[], laneIndex: number): boolean {
  if (!guide.includes(stationId)) {
    return true;
  }
  const atGuideEnd = stationId === guide[0] || stationId === guide[guide.length - 1];
  return atGuideEnd && Math.abs(laneIndex) > 0.5;
}

function taperDistance(stationGap: number, laneGap: number, sliceLength: number): number {
  const desired = Math.max(laneGap * TAPER_LANES, stationGap * OFF_GUIDE_TAPER_RATIO);
  return Math.min(desired, sliceLength * MAX_TAPER_SHARE);
}

// The bundled path between two stations for a route, or null when the segment keeps its real curve.
export function bundledSegment(
  fromStationId: string,
  toStationId: string,
  routeId: string,
  positions: ReadonlyMap<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  bundles: readonly TrackBundle[] = TRACK_BUNDLES,
): BundledSegment | null {
  const match = findBundledLane(fromStationId, toStationId, routeId, bundles);
  if (match === null) {
    return null;
  }
  const fromPos = positions.get(fromStationId);
  const toPos = positions.get(toStationId);
  if (fromPos === undefined || toPos === undefined) {
    return null;
  }
  const guide = guidePolyline(match.bundle.guide, positions, curves);
  if (guide === null) {
    return null;
  }
  const laneOffset = match.lane.lane * gap;
  const lanePath = offsetPolyline(guide, laneOffset);
  if (lanePath.length !== guide.length) {
    return null;
  }

  const startProjection = projectOntoPolyline(fromPos, guide);
  const endProjection = projectOntoPolyline(toPos, guide);
  const { points: slice, reversed } = slicePolyline(lanePath, startProjection, endProjection);
  if (slice.length < 2) {
    return { points: [fromPos, toPos], startOffset: 0, endOffset: 0 };
  }

  let signedOffset = laneOffset;
  if (reversed) {
    signedOffset = -laneOffset;
  }

  const sliceLength = polylineLength(slice);
  let startTrim = 0;
  let endTrim = 0;
  let prependFrom = false;
  let appendTo = false;
  let startOffset = signedOffset;
  let endOffset = signedOffset;

  const connectStart = needsConnector(fromStationId, match.bundle.guide, match.lane.lane);
  if (connectStart) {
    const startGap = Math.hypot(fromPos.x - slice[0].x, fromPos.y - slice[0].y);
    if (startGap > 0.000001) {
      startTrim = taperDistance(startGap, gap, sliceLength);
      prependFrom = true;
      startOffset = 0;
    }
  }

  const connectEnd = needsConnector(toStationId, match.bundle.guide, match.lane.lane);
  if (connectEnd) {
    const last = slice[slice.length - 1];
    const endGap = Math.hypot(toPos.x - last.x, toPos.y - last.y);
    if (endGap > 0.000001) {
      endTrim = taperDistance(endGap, gap, sliceLength);
      appendTo = true;
      endOffset = 0;
    }
  }

  let points = trimEnd(trimStart(slice, startTrim), endTrim);
  if (prependFrom) {
    points = [fromPos, ...points];
  }
  if (appendTo) {
    points = [...points, toPos];
  }

  return { points: withoutConsecutiveRepeats(points), startOffset, endOffset };
}
