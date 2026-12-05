import { memo, useMemo } from "react";
import type { MouseEvent } from "react";
import type { Complex, Line, Track, Train } from "../api/types.ts";
import { curveLookup } from "./trackCurves.ts";
import type { TrackCurves } from "./trackCurves.ts";
import { toWorld } from "./webMercator.ts";
import { assignLanes } from "./lanes.ts";
import type { RouteLanes } from "./lanes.ts";
import { colorFamilies } from "./families.ts";
import type { ColorFamily } from "./families.ts";
import { buildLaneGeometry, buildRouteGeometry, geometryPath, nearestRouteAcrossFamilies } from "./subwayGeometry.ts";
import type { HitSegment } from "./subwayGeometry.ts";
import { stationPositions } from "./subwayData.ts";
import { localPoint } from "./localCoordinates.ts";
import { mapSizes } from "./mapSizes.ts";
import type { MapSizes } from "./mapSizes.ts";
import { labelOffset, mapLabelName, nearestStation, placeLabels, stationHitRadius, visibleStations } from "./stationLabels.ts";
import type { Label, MapStation } from "./stationLabels.ts";
import type { Point } from "./webMercator.ts";
import { TrainLayer } from "./TrainLayer.tsx";
import "./SubwayLayer.css";

type SubwayLayerProps = {
  lines: Line[];
  // Real track curves; until they load (or if the request fails) lines run straight between stations.
  tracks?: Track[];
  complexes: Complex[];
  // Every station as the map draws it (stationLabels.mapStations), built once in App.
  stations: MapStation[];
  // The camera scale of the current quarter-zoom step. Every size here is drawn for it.
  scale: number;
  focusedRouteId: string | null;
  hoveredRouteId: string | null;
  onFocusLine: (routeId: string | null) => void;
  onHoverLine: (routeId: string | null) => void;
  onSelectGroup: (groupId: string) => void;
  // Live trains; only the focused line's trains are drawn.
  trains?: Train[];
  isStale?: boolean;
  selectedTripId?: string | null;
  onSelectTrain?: (tripId: string) => void;
  // The stop the line's stop slider points at, ringed on the map.
  markedStationId?: string | null;
  // A planned trip is on the map, so everything here steps back (design.md, Plan a trip: the rest dims).
  dimmed?: boolean;
};

// design.md, Interactions: a focused line drops everything else to 13%, a hovered one to 45%.
const FOCUS_DIM_OPACITY = 0.13;
const HOVER_DIM_OPACITY = 0.45;
// An invisible stroke this many screen pixels wide over each line catches hovers and clicks,
// so a 2px line is still easy to hit.
const LINE_HIT_WIDTH = 18;

type FamilyRoute = { family: ColorFamily; route: RouteLanes };
type FamilyPath = { family: ColorFamily; d: string; hitSegments: HitSegment[] };
type ActivePath = { family: ColorFamily; d: string };

function mapPoint(event: MouseEvent<SVGGraphicsElement>): Point | null {
  const matrix = event.currentTarget.getScreenCTM();
  if (matrix === null) {
    return null;
  }
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
}

// A click that ends a drag should not select anything; the map controller marks drags.
function endedADrag(event: MouseEvent<SVGGraphicsElement>): boolean {
  return event.currentTarget.ownerSVGElement?.dataset.mapMoved === "true";
}

function useLocalPositions(complexes: Complex[]): Map<string, Point> {
  return useMemo(() => {
    const local = new Map<string, Point>();
    for (const [stationId, point] of stationPositions(complexes)) {
      local.set(stationId, localPoint(point));
    }
    return local;
  }, [complexes]);
}

// A shared empty list, so a missing tracks prop doesn't rebuild the curves every render.
const NO_TRACKS: Track[] = [];
const NO_TRAINS: Train[] = [];
// A shared do-nothing default, so a missing onSelectTrain doesn't break TrainLayer's memo.
function ignoreTrainSelect(): void {}

function useLocalCurves(tracks: Track[]): TrackCurves<Point> {
  return useMemo(() => {
    const localTracks = [];
    for (const track of tracks) {
      const points: Point[] = [];
      for (const coordinates of track.points) {
        points.push(localPoint(toWorld(coordinates)));
      }
      localTracks.push({ stationIds: track.stationIds, points });
    }
    return curveLookup(localTracks);
  }, [tracks]);
}

function useFamilyRoutes(lines: Line[], positions: Map<string, Point>): FamilyRoute[] {
  return useMemo(() => {
    if (positions.size === 0) {
      return [];
    }
    const families = colorFamilies(lines);
    const familyLines: Line[] = [];
    const familiesByKey = new Map<string, ColorFamily>();
    for (const family of families) {
      familyLines.push(family.line);
      familiesByKey.set(family.key, family);
    }
    const result: FamilyRoute[] = [];
    for (const route of assignLanes(familyLines, positions).routes) {
      result.push({ family: familiesByKey.get(route.routeId)!, route });
    }
    return result;
  }, [lines, positions]);
}

function familyPaths(
  routes: FamilyRoute[],
  positions: Map<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
): FamilyPath[] {
  const result: FamilyPath[] = [];
  for (const { family, route } of routes) {
    const geometry = buildRouteGeometry(route, family.routeSegments, positions, curves, gap);
    result.push({ family, d: geometryPath(geometry.lines), hitSegments: geometry.hitSegments });
  }
  return result;
}

function activeFamilyPaths(
  routes: FamilyRoute[],
  positions: Map<string, Point>,
  curves: TrackCurves<Point>,
  gap: number,
  onlyRouteId: string,
): ActivePath[] {
  const result: ActivePath[] = [];
  for (const { family, route } of routes) {
    const segments = family.routeSegments.get(onlyRouteId);
    if (segments === undefined) {
      continue;
    }
    const geometry = buildLaneGeometry(route, positions, curves, gap, segments);
    result.push({ family, d: geometryPath(geometry) });
  }
  return result;
}

type LinesProps = {
  paths: FamilyPath[];
  activePaths: ActivePath[];
  sizes: MapSizes;
  activeSizes: MapSizes;
  scale: number;
  opacity: number;
  onFocusLine: SubwayLayerProps["onFocusLine"];
  onHoverLine: SubwayLayerProps["onHoverLine"];
};

// memo: a train poll re-renders SubwayLayer every 15 s, but the lines only change on zoom, hover, or focus.
const Lines = memo(function Lines({ paths, activePaths, sizes, activeSizes, scale, opacity, onFocusLine, onHoverLine }: LinesProps) {
  function routeUnderPointer(event: MouseEvent<SVGGraphicsElement>): string | null {
    const point = mapPoint(event);
    if (point === null) {
      return null;
    }
    return nearestRouteAcrossFamilies(paths, point);
  }

  const casings = [];
  const colors = [];
  const hitAreas = [];
  for (const path of paths) {
    casings.push(<path key={path.family.key} d={path.d} />);
    colors.push(<path key={path.family.key} d={path.d} stroke={path.family.color} />);
    hitAreas.push(<path key={path.family.key} d={path.d} />);
  }
  const activeCasings = [];
  const activeColors = [];
  for (const path of activePaths) {
    activeCasings.push(<path key={path.family.key} d={path.d} />);
    activeColors.push(<path key={path.family.key} d={path.d} stroke={path.family.color} />);
  }
  return <>
    <g className="subway-layer__casing" opacity={opacity} strokeWidth={sizes.casingWidth / scale}>{casings}</g>
    <g className="subway-layer__line" opacity={opacity} pointerEvents="none" strokeWidth={sizes.lineWidth / scale}>{colors}</g>
    <g className="subway-layer__casing" pointerEvents="none" strokeWidth={activeSizes.casingWidth / scale}>{activeCasings}</g>
    <g className="subway-layer__line" pointerEvents="none" strokeWidth={activeSizes.lineWidth / scale}>{activeColors}</g>
    <g
      className="subway-layer__hit-area"
      strokeWidth={LINE_HIT_WIDTH / scale}
      onMouseMove={(event) => onHoverLine(routeUnderPointer(event))}
      onMouseLeave={() => onHoverLine(null)}
      onClick={(event) => {
        if (endedADrag(event)) {
          return;
        }
        event.stopPropagation();
        onFocusLine(routeUnderPointer(event));
      }}
    >
      {hitAreas}
    </g>
  </>;
});

function dotPath(stations: MapStation[]): string {
  const commands: string[] = [];
  for (const station of stations) {
    // A zero-length line with round caps draws a dot whose size is just its stroke width.
    commands.push(`M ${station.point.x.toFixed(2)} ${station.point.y.toFixed(2)} h 0`);
  }
  return commands.join(" ");
}

type DotGroup = { key: string; stations: MapStation[]; radius: number; outline: number; onFocusedLine: boolean };

function dotGroups(stations: MapStation[], scale: number, focusedRouteId: string | null): DotGroup[] {
  const groups = new Map<string, DotGroup>();
  for (const station of stations) {
    const focused = focusedRouteId !== null && station.routeIds.includes(focusedRouteId);
    const key = `${station.sizeClass}-${focused}`;
    let group = groups.get(key);
    if (group === undefined) {
      const sizes = mapSizes(scale, focused);
      group = { key, stations: [], radius: sizes.dotRadii[station.sizeClass], outline: sizes.dotOutline, onFocusedLine: focused };
      groups.set(key, group);
    }
    group.stations.push(station);
  }
  return [...groups.values()];
}

type DotsProps = {
  stations: MapStation[];
  scale: number;
  focusedRouteId: string | null;
  onSelectGroup: SubwayLayerProps["onSelectGroup"];
};

// memo: Dots and Labels redraw only when their own props change, not on every hover
// or train update that redraws the rest of the layer.
const Dots = memo(function Dots({ stations, scale, focusedRouteId, onSelectGroup }: DotsProps) {
  function selectNearest(event: MouseEvent<SVGGElement>) {
    if (endedADrag(event)) {
      return;
    }
    const point = mapPoint(event);
    if (point === null) {
      return;
    }
    const station = nearestStation(stations, point, scale, focusedRouteId);
    if (station !== null) {
      event.stopPropagation();
      onSelectGroup(station.groupId);
    }
  }

  const dimmed = [];
  const shown = [];
  for (const group of dotGroups(stations, scale, focusedRouteId)) {
    const d = dotPath(group.stations);
    const fillWidth = (group.radius * 2) / scale;
    const outlineWidth = (group.radius + group.outline) * 2 / scale;
    const hitWidth = (stationHitRadius(group.radius) * 2) / scale;
    const dot = <g key={group.key}>
      <path className="subway-layer__dot-hit" d={d} strokeWidth={hitWidth} />
      <path className="subway-layer__dot-outline" d={d} strokeWidth={outlineWidth} />
      <path className="subway-layer__dot-fill" d={d} strokeWidth={fillWidth} />
    </g>;
    // With a line focused, other stations fade like the other lines do.
    if (focusedRouteId !== null && !group.onFocusedLine) {
      dimmed.push(dot);
    } else {
      shown.push(dot);
    }
  }
  return <g className="subway-layer__dots" onClick={selectNearest}>
    <g opacity={FOCUS_DIM_OPACITY}>{dimmed}</g>
    <g>{shown}</g>
  </g>;
});

type LabelsProps = { labels: Label[]; scale: number; focusedRouteId: string | null };

const Labels = memo(function Labels({ labels, scale, focusedRouteId }: LabelsProps) {
  const sizes = mapSizes(scale);
  const texts = [];
  for (const label of labels) {
    const { station } = label;
    const left = station.point.x + labelOffset(station, scale, focusedRouteId) / scale;
    texts.push(<text key={station.complexId} x={left} y={station.point.y}>{mapLabelName(station.name)}</text>);
  }
  return <g className="subway-layer__labels" fontSize={sizes.labelSize / scale} strokeWidth={sizes.labelHalo / scale}>
    {texts}
  </g>;
});

type StopRingProps = { stationId: string | null; positions: Map<string, Point>; sizes: MapSizes; scale: number };

function StopRing({ stationId, positions, sizes, scale }: StopRingProps) {
  if (stationId === null) {
    return null;
  }
  const point = positions.get(stationId);
  if (point === undefined) {
    return null;
  }
  const radius = (sizes.dotRadii[2] * 1.9) / scale;
  return <circle className="subway-layer__stop-ring" cx={point.x} cy={point.y} r={radius} strokeWidth={(sizes.dotOutline * 1.4) / scale} />;
}

export const SubwayLayer = memo(function SubwayLayer({
  lines, tracks = NO_TRACKS, complexes, stations, scale, focusedRouteId, hoveredRouteId, onFocusLine, onHoverLine, onSelectGroup,
  trains = NO_TRAINS, isStale = false, selectedTripId = null, onSelectTrain = ignoreTrainSelect, markedStationId = null, dimmed = false,
}: SubwayLayerProps) {
  const positions = useLocalPositions(complexes);
  const curves = useLocalCurves(tracks);
  const routes = useFamilyRoutes(lines, positions);
  const sizes = useMemo(() => mapSizes(scale), [scale]);
  const activeSizes = useMemo(() => mapSizes(scale, focusedRouteId !== null), [scale, focusedRouteId]);
  const laneGap = sizes.laneGap / scale;
  const activeRouteId = focusedRouteId ?? hoveredRouteId;

  const paths = useMemo(() => familyPaths(routes, positions, curves, laneGap), [routes, positions, curves, laneGap]);
  const activePaths = useMemo(() => {
    if (activeRouteId === null) {
      return [];
    }
    return activeFamilyPaths(routes, positions, curves, laneGap, activeRouteId);
  }, [routes, positions, curves, laneGap, activeRouteId]);

  const visible = useMemo(() => visibleStations(stations, scale, focusedRouteId), [stations, scale, focusedRouteId]);
  const labels = useMemo(() => placeLabels(stations, scale, focusedRouteId), [stations, scale, focusedRouteId]);

  let opacity = 1;
  if (focusedRouteId !== null) {
    opacity = FOCUS_DIM_OPACITY;
  } else if (hoveredRouteId !== null) {
    opacity = HOVER_DIM_OPACITY;
  }

  let layerClass = "subway-layer";
  if (dimmed) {
    layerClass = "subway-layer subway-layer--dimmed";
  }

  return <g className={layerClass} data-station-count={visible.length}>
    <Lines
      paths={paths}
      activePaths={activePaths}
      sizes={sizes}
      activeSizes={activeSizes}
      scale={scale}
      opacity={opacity}
      onFocusLine={onFocusLine}
      onHoverLine={onHoverLine}
    />
    <Dots stations={visible} scale={scale} focusedRouteId={focusedRouteId} onSelectGroup={onSelectGroup} />
    <StopRing stationId={markedStationId} positions={positions} sizes={mapSizes(scale, true)} scale={scale} />
    <TrainLayer
      trains={trains}
      focusedRouteId={focusedRouteId}
      familyLanes={routes}
      positions={positions}
      curves={curves}
      laneGap={laneGap}
      scale={scale}
      isStale={isStale}
      selectedTripId={selectedTripId}
      onSelectTrain={onSelectTrain}
    />
    <Labels labels={labels} scale={scale} focusedRouteId={focusedRouteId} />
  </g>;
});
