import { memo, useEffect, useMemo, useRef } from "react";
import type { CSSProperties } from "react";
import type { Train } from "../api/types.ts";
import { lineColor } from "../lineColors.ts";
import { classifyTrain, estimateProgress, stationIdForStop } from "../trains/positionEstimate.ts";
import type { TrainClassification } from "../trains/positionEstimate.ts";
import { advanceMarker, easedEstimate, headingAtStation, laneLookup, lanePath, spotPastStation } from "../trains/trainPlacement.ts";
import type { FamilyLanes, LaneLookup, TrainMarker, TrainSpot } from "../trains/trainPlacement.ts";
import { mapSizes } from "./mapSizes.ts";
import { pointAlong } from "./trackCurves.ts";
import type { TrackCurves } from "./trackCurves.ts";
import type { Point } from "./webMercator.ts";
import "./TrainLayer.css";

type TrainLayerProps = {
  trains: Train[];
  focusedRouteId: string | null;
  familyLanes: FamilyLanes[];
  positions: ReadonlyMap<string, Point>;
  curves: TrackCurves<Point>;
  // Lane gap in map units, the same one the lines were drawn with.
  laneGap: number;
  scale: number;
  // Sonar stops when the feed is stale (design.md, Trains).
  isStale: boolean;
  selectedTripId: string | null;
  onSelectTrain: (tripId: string) => void;
};

// Markers move a little each tick and a CSS transition of the same length glides
// between ticks, so the map never runs an animation loop for trains.
const TICK_MS = 250;
const TRAIL_DOTS = 5;

function transformFor(spot: TrainSpot): string {
  let angle = 0;
  if (spot.direction !== null) {
    angle = (Math.atan2(spot.direction.y, spot.direction.x) * 180) / Math.PI;
  }
  return `translate(${spot.point.x}px, ${spot.point.y}px) rotate(${angle}deg)`;
}

type ShownTrain = { train: Train; classification: TrainClassification };

function trainsOnLine(trains: Train[], routeId: string | null, nowMs: number): ShownTrain[] {
  const shown: ShownTrain[] = [];
  if (routeId === null) {
    return shown;
  }
  for (const train of trains) {
    if (train.routeId === routeId) {
      shown.push({ train, classification: classifyTrain(train, nowMs) });
    }
  }
  return shown;
}

type Placement = {
  lookup: LaneLookup;
  positions: ReadonlyMap<string, Point>;
  curves: TrackCurves<Point>;
  laneGap: number;
  // How far past its station a stopped train sits, in map units.
  pastStation: number;
  // Lanes already built, keyed "routeId from>to". A new map starts whenever the zoom or the data changes.
  lanePaths: Map<string, Point[] | null>;
};

function cachedLanePath(routeId: string, fromStationId: string, toStationId: string, placement: Placement): Point[] | null {
  const key = `${routeId} ${fromStationId}>${toStationId}`;
  const saved = placement.lanePaths.get(key);
  if (saved !== undefined) {
    return saved;
  }
  const path = lanePath(fromStationId, toStationId, routeId, placement.lookup, placement.positions, placement.curves, placement.laneGap);
  placement.lanePaths.set(key, path);
  return path;
}

// Where to draw a train, and whether it is moving between two stations.
type PlacedTrain = { spot: TrainSpot; moving: boolean };

function placeTrain(train: Train, markers: Map<string, TrainMarker>, elapsedMs: number, placement: Placement): PlacedTrain | null {
  const estimate = estimateProgress(train, Date.now());
  const marker = advanceMarker(markers.get(train.tripId), estimate, elapsedMs);
  markers.set(train.tripId, marker);
  const eased = easedEstimate(estimate, marker);
  if (eased.kind === "between") {
    const path = cachedLanePath(train.routeId, eased.fromStationId, eased.toStationId, placement);
    if (path === null) {
      return null;
    }
    return { spot: pointAlong(path, eased.progress), moving: true };
  }
  const station = placement.positions.get(eased.stationId);
  if (station === undefined) {
    return null;
  }
  const heading = headingAtStation(train, placement.positions);
  return { spot: spotPastStation(station, heading, placement.pastStation), moving: false };
}

type MarkerShapeProps = { half: number; color: string; isLive: boolean; hasDirection: boolean; dash: string };

// The train marker (owner's pick, option C): a small square block in the line color with
// a dark arrow pointing the way it travels. Drawn pointing along +x; the group rotates it.
// Ghost and unassigned trains are hollow and dashed: a report, not a sighting.
function MarkerShape({ half, color, isLive, hasDirection, dash }: MarkerShapeProps) {
  let blockClass = "train-layer__block";
  let fill = color;
  let arrowFill = "var(--color-ink)";
  let hollowStyle: CSSProperties | undefined;
  if (!isLive) {
    blockClass += " train-layer__block--hollow";
    fill = "var(--color-map-backdrop)";
    arrowFill = color;
    hollowStyle = { stroke: color, strokeDasharray: dash };
  }
  const corner = half * 0.2;
  let arrow = null;
  if (hasDirection) {
    const back = -half * 0.35;
    const tip = half * 0.55;
    const spread = half * 0.6;
    arrow = <path d={`M ${back} ${-spread} L ${tip} 0 L ${back} ${spread} Z`} fill={arrowFill} />;
  }
  return <>
    <rect className={blockClass} x={-half} y={-half} width={half * 2} height={half * 2} rx={corner} fill={fill} style={hollowStyle} />
    {arrow}
  </>;
}

type SonarProps = { shown: ShownTrain[]; positions: ReadonlyMap<string, Point>; radius: number; isStale: boolean };

// Sonar marks the reported station of each live, stopped train, never the train itself.
function Sonar({ shown, positions, radius, isStale }: SonarProps) {
  const rings = [];
  const ringed = new Set<string>();
  for (const { train, classification } of shown) {
    if (classification !== "live" || train.status !== "STOPPED_AT") {
      continue;
    }
    const stationId = stationIdForStop(train.stopId);
    const station = positions.get(stationId);
    if (station === undefined || ringed.has(stationId)) {
      continue;
    }
    ringed.add(stationId);
    rings.push(<circle key={stationId} className="train-layer__sonar" cx={station.x} cy={station.y} r={radius} />);
  }
  let className = "train-layer__sonars";
  if (isStale) {
    className += " train-layer__sonars--stale";
  }
  return <g className={className}>{rings}</g>;
}

// memo: hovering a line re-renders SubwayLayer, but trains only change on a poll; the timer below moves them.
export const TrainLayer = memo(function TrainLayer({
  trains, focusedRouteId, familyLanes, positions, curves, laneGap, scale, isStale, selectedTripId, onSelectTrain,
}: TrainLayerProps) {
  const lookup = useMemo(() => laneLookup(familyLanes), [familyLanes]);
  const markersRef = useRef(new Map<string, TrainMarker>());
  const elementsRef = useRef(new Map<string, SVGGElement>());
  // Rebuilt only when the trains or the focused line change, so the timer below is not
  // restarted by every hover or zoom step.
  const shown = useMemo(() => trainsOnLine(trains, focusedRouteId, Date.now()), [trains, focusedRouteId]);
  const sizes = mapSizes(scale, true);
  const markerHalf = (sizes.dotRadii[1] * 1.1) / scale;
  const outline = sizes.dotOutline / scale;
  const trailRadius = (sizes.lineWidth * 0.32) / scale;
  const trailSpacing = markerHalf * 1.3;
  // Dash lengths in map units, so the dashes look the same at every zoom.
  const dash = `${outline * 2} ${outline * 1.5}`;
  // Clear the biggest station dot, plus a small gap.
  const pastStation = (sizes.dotRadii[2] + sizes.dotOutline) / scale + markerHalf + 2 / scale;
  const lanePaths = useMemo(() => new Map<string, Point[] | null>(), [lookup, positions, curves, laneGap]);
  const placement: Placement = { lookup, positions, curves, laneGap, pastStation, lanePaths };
  // The ticking timer reads the latest placement without restarting on every render.
  const placementRef = useRef(placement);
  placementRef.current = placement;

  useEffect(() => {
    // Forget trains no longer shown: trips that ended, or another line's trains.
    const shownTripIds = new Set<string>();
    for (const { train } of shown) {
      shownTripIds.add(train.tripId);
    }
    for (const tripId of markersRef.current.keys()) {
      if (!shownTripIds.has(tripId)) {
        markersRef.current.delete(tripId);
      }
    }
    if (shown.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      for (const { train } of shown) {
        const element = elementsRef.current.get(train.tripId);
        const placed = placeTrain(train, markersRef.current, TICK_MS, placementRef.current);
        if (element !== undefined && placed !== null) {
          element.style.transform = transformFor(placed.spot);
        }
      }
    }, TICK_MS);
    return () => window.clearInterval(timer);
  }, [shown]);

  if (shown.length === 0) {
    return null;
  }

  const color = lineColor(focusedRouteId ?? "");

  const markers = [];
  for (const { train, classification } of shown) {
    const placed = placeTrain(train, markersRef.current, 0, placement);
    if (placed === null) {
      continue;
    }
    const isLive = classification === "live";
    const trail = [];
    const { spot } = placed;
    // Only a train placed between two stations trails dots; one drawn at a station
    // (stopped, or with no timetable to place it) stands still.
    if (isLive && placed.moving) {
      for (let index = 1; index <= TRAIL_DOTS; index += 1) {
        const fade = 1 - index / (TRAIL_DOTS + 1);
        trail.push(<circle key={index} className="train-layer__trail" cx={-index * trailSpacing} cy={0} r={trailRadius} opacity={fade} />);
      }
    }
    let ring = null;
    if (train.tripId === selectedTripId) {
      const ringHalf = markerHalf + outline * 3;
      ring = <rect className="train-layer__selected" x={-ringHalf} y={-ringHalf} width={ringHalf * 2} height={ringHalf * 2} rx={ringHalf * 0.35} />;
    }
    // An invisible square at least 24px across, so a small marker is still easy to tap.
    const hitHalf = Math.max(markerHalf * 1.6, 12 / scale);
    markers.push(<g
      key={train.tripId}
      className="train-layer__train"
      onClick={(event) => {
        // A click that ends a drag of the map is not a tap on the train.
        if (event.currentTarget.ownerSVGElement?.dataset.mapMoved === "true") {
          return;
        }
        event.stopPropagation();
        onSelectTrain(train.tripId);
      }}
      style={{ transform: transformFor(spot), transitionDuration: `${TICK_MS}ms` }}
      ref={(element) => {
        if (element === null) {
          elementsRef.current.delete(train.tripId);
        } else {
          elementsRef.current.set(train.tripId, element);
        }
      }}
    >
      <rect className="train-layer__hit" x={-hitHalf} y={-hitHalf} width={hitHalf * 2} height={hitHalf * 2} />
      {trail}
      {ring}
      <MarkerShape half={markerHalf} color={color} isLive={isLive} hasDirection={spot.direction !== null} dash={dash} />
    </g>);
  }

  return <g className="train-layer">
    <Sonar shown={shown} positions={positions} radius={(sizes.dotRadii[2] * 1.2) / scale} isStale={isStale} />
    <g strokeWidth={outline}>{markers}</g>
  </g>;
});
