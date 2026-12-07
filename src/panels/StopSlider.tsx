import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, RefObject, TransitionEvent } from "react";
import type { Train } from "../api/types.ts";
import { lineColor } from "../lineColors.ts";
import { classifyTrain, estimateProgress } from "../trains/positionEstimate.ts";
import { TrainMarkerShape } from "../trains/TrainMarker.tsx";
import { LineMark, LineMarks } from "./LineMark.tsx";
import { flingColumn, flingGlideMs } from "./sliderFling.ts";
import { findStop, nearestOnRoute, nearestStop, routeThrough, sliderTrainSpot, stopInLane } from "./sliderLayout.ts";
import type { SliderLayout, SliderStop, SliderTrainSpot } from "./sliderLayout.ts";
import "./StopSlider.css";

type StopSliderProps = {
  routeId: string;
  layout: SliderLayout;
  stationName: (stationId: string) => string;
  // The other lines at a stop, shown beside its name.
  transfersAt: (stationId: string) => string[];
  trains: Train[];
  nowMs: number;
  selectedStationId: string | null;
  onSelectStation: (stationId: string) => void;
  onSelectTrain: (tripId: string) => void;
};

// The rail is zoomed in: every stop gets STOP_SPACING pixels, so a long line runs past the
// panel's edges and scrolls. The knob stays in the middle and the line slides under it.
// Drawn like the map's line: a bold stroke in the line color with white stops. Trains ride
// just above the rail heading left and just below heading right.
const STOP_SPACING = 40;
const LANE_HEIGHT = 30;
const EDGE = 18;
const KNOB_HALF = 10;
const RAIL_WIDTH = 5;
const STOP_RADIUS = 5;
const TRAIN_OFFSET = 12;
const TRAIN_LENGTH = 16;
const END_BAR_HALF = 16;
// A press that moves less than this is a tap on a stop, not a drag.
const TAP_SLOP = 4;
// A finger held still this long before lifting ends the drag with no momentum.
const FLING_STALE_MS = 80;

function stopX(column: number): number {
  return column * STOP_SPACING;
}

function stopY(layout: SliderLayout, lane: number): number {
  return EDGE + (lane - layout.minLane) * LANE_HEIGHT;
}

// Straight along a lane. Between lanes, the bend takes one stop's width next to the
// main-line end: right after a split, right before a merge.
function trackPath(layout: SliderLayout, from: SliderStop, to: SliderStop): string {
  const fromX = stopX(from.column);
  const toX = stopX(to.column);
  const fromY = stopY(layout, from.lane);
  const toY = stopY(layout, to.lane);
  if (fromY === toY) {
    return `M ${fromX} ${fromY} L ${toX} ${toY}`;
  }
  const bend = Math.min(STOP_SPACING, toX - fromX);
  const leavingMainLine = Math.abs(to.lane) > Math.abs(from.lane);
  if (leavingMainLine) {
    const middle = fromX + bend / 2;
    return `M ${fromX} ${fromY} C ${middle} ${fromY} ${middle} ${toY} ${fromX + bend} ${toY} L ${toX} ${toY}`;
  }
  const middle = toX - bend / 2;
  return `M ${fromX} ${fromY} L ${toX - bend} ${fromY} C ${middle} ${fromY} ${middle} ${toY} ${toX} ${toY}`;
}

type TrackMapProps = { layout: SliderLayout; color: string };

// memo: the whole line is drawn once at its zoomed size; dragging only slides it sideways.
const TrackMap = memo(function TrackMap({ layout, color }: TrackMapProps) {
  const stopsById = new Map<string, SliderStop>();
  for (const stop of layout.stops) {
    stopsById.set(stop.stationId, stop);
  }
  const tracks = [];
  for (const track of layout.tracks) {
    const from = stopsById.get(track.fromStationId);
    const to = stopsById.get(track.toStationId);
    if (from !== undefined && to !== undefined) {
      tracks.push(<path key={`${track.fromStationId}>${track.toStationId}`} d={trackPath(layout, from, to)} />);
    }
  }
  // A stop with track on only one side is the end of the line: a bar across the rail says so,
  // so the empty side of the rail reads as "the line ends here", not as missing drawing.
  const trackCount = new Map<string, number>();
  for (const track of layout.tracks) {
    trackCount.set(track.fromStationId, (trackCount.get(track.fromStationId) ?? 0) + 1);
    trackCount.set(track.toStationId, (trackCount.get(track.toStationId) ?? 0) + 1);
  }
  const ends = [];
  for (const stop of layout.stops) {
    if (trackCount.get(stop.stationId) === 1) {
      const x = stopX(stop.column);
      const y = stopY(layout, stop.lane);
      ends.push(<path key={stop.stationId} d={`M ${x} ${y - END_BAR_HALF} L ${x} ${y + END_BAR_HALF}`} />);
    }
  }
  const ticks = [];
  for (const stop of layout.stops) {
    ticks.push(<circle key={stop.stationId} cx={stopX(stop.column)} cy={stopY(layout, stop.lane)} r={STOP_RADIUS} />);
  }
  return <>
    <g className="stop-slider__tracks" stroke={color} strokeWidth={RAIL_WIDTH}>{tracks}{ends}</g>
    <g className="stop-slider__ticks">{ticks}</g>
  </>;
});

type PlacedSliderTrain = { train: Train; spot: SliderTrainSpot; isLive: boolean };

function placeSliderTrains(trains: Train[], routeId: string, layout: SliderLayout, nowMs: number): PlacedSliderTrain[] {
  const placed: PlacedSliderTrain[] = [];
  for (const train of trains) {
    if (train.routeId !== routeId) {
      continue;
    }
    const spot = sliderTrainSpot(layout, estimateProgress(train, nowMs), train.direction);
    if (spot === null) {
      continue;
    }
    placed.push({ train, spot, isLive: classifyTrain(train, nowMs) === "live" });
  }
  return placed;
}

type SliderTrainProps = { layout: SliderLayout; placed: PlacedSliderTrain; color: string };

// The tripId on the group lets a tap on the rail tell a train from a stop.
function SliderTrain({ layout, placed, color }: SliderTrainProps) {
  const { train, spot, isLive } = placed;
  const x = stopX(spot.column);
  let y = stopY(layout, spot.lane) + TRAIN_OFFSET;
  let angle = 0;
  if (spot.side === "before") {
    y = stopY(layout, spot.lane) - TRAIN_OFFSET;
    angle = 180;
  }
  let className = "stop-slider__train";
  if (!isLive) {
    className += " stop-slider__train--hollow";
  }
  return <g className={className} data-trip-id={train.tripId} style={{ transform: `translate(${x}px, ${y}px) rotate(${angle}deg)` }}>
    <rect x={-TRAIN_LENGTH} y={-TRAIN_LENGTH / 2} width={TRAIN_LENGTH * 2} height={TRAIN_LENGTH} fill="transparent" />
    <TrainMarkerShape length={TRAIN_LENGTH} color={color} isHollow={!isLive} dash="2.5 2" />
  </g>;
}

function useRailWidth(): [RefObject<SVGSVGElement | null>, number] {
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState<number>(0);
  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) {
      return;
    }
    const observer = new ResizeObserver(() => setWidth(svg.getBoundingClientRect().width));
    observer.observe(svg);
    return () => observer.disconnect();
  }, []);
  return [svgRef, width];
}

// What a press remembers: where it started, and the route it slides along, fixed for the
// whole drag so crossing a fork never switches prongs mid-drag. The last move and its speed
// (columns per ms) decide the momentum on release.
type Press = {
  startX: number;
  startPosition: number;
  route: SliderStop[];
  moved: boolean;
  position: number;
  lastX: number;
  lastTime: number;
  velocity: number;
};

// design.md, Interactions: the stop slider, drawn as the line's own track map, zoomed in
// around the picked stop. Drag to slide along the route the knob is on; tap any stop,
// including one on a prong, to jump there. Arrow keys step along the route, up and down
// hop onto the prong above or below, Home and End jump to the route's ends.
// memo: skips re-rendering when App re-renders for anything but its own props.
export const StopSlider = memo(function StopSlider({
  routeId, layout, stationName, transfersAt, trains, nowMs, selectedStationId, onSelectStation, onSelectTrain,
}: StopSliderProps) {
  const [svgRef, width] = useRailWidth();
  const pressRef = useRef<Press | null>(null);
  const mapGroupRef = useRef<SVGGElement>(null);
  // Where the knob sits, in columns, while a drag is under way; null otherwise.
  const [dragPosition, setDragPosition] = useState<number | null>(null);
  // How long the glide after a fling lasts; null for the normal short glide.
  const [flingMs, setFlingMs] = useState<number | null>(null);

  let selected: SliderStop | null = null;
  if (selectedStationId !== null) {
    selected = findStop(layout, selectedStationId);
  }
  let anchorId = layout.mainRun[0];
  if (selected !== null) {
    anchorId = selected.stationId;
  }
  const route = useMemo(() => routeThrough(layout, anchorId), [layout, anchorId]);
  const anchor = findStop(layout, anchorId);
  if (anchor === null || route.length === 0) {
    return null;
  }

  let position = anchor.column;
  if (dragPosition !== null) {
    position = dragPosition;
  }
  const offsetX = width / 2 - stopX(position);
  const height = 2 * EDGE + (layout.maxLane - layout.minLane) * LANE_HEIGHT;

  function pick(stop: SliderStop | null) {
    if (stop !== null && stop.stationId !== selectedStationId) {
      onSelectStation(stop.stationId);
    }
  }

  // Mid-glide the line is still moving toward the picked stop, so a press catches it where it
  // is on screen, not where it is headed.
  function visiblePosition(): number {
    const group = mapGroupRef.current;
    if (group === null) {
      return position;
    }
    const matrix = new DOMMatrix(getComputedStyle(group).transform);
    return (width / 2 - matrix.e) / STOP_SPACING;
  }

  function pressDown(event: PointerEvent<SVGSVGElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const startPosition = visiblePosition();
    setFlingMs(null);
    pressRef.current = {
      startX: event.clientX,
      startPosition,
      route,
      moved: false,
      position: startPosition,
      lastX: event.clientX,
      lastTime: event.timeStamp,
      velocity: 0,
    };
  }

  function trackVelocity(press: Press, event: PointerEvent<SVGSVGElement>) {
    const elapsed = Math.max(1, event.timeStamp - press.lastTime);
    // Dragging right brings earlier stops to the middle, so the position falls.
    press.velocity = -(event.clientX - press.lastX) / STOP_SPACING / elapsed;
    press.lastX = event.clientX;
    press.lastTime = event.timeStamp;
  }

  function pressMove(event: PointerEvent<SVGSVGElement>) {
    const press = pressRef.current;
    if (press === null) {
      return;
    }
    trackVelocity(press, event);
    const movedBy = event.clientX - press.startX;
    if (Math.abs(movedBy) > TAP_SLOP) {
      press.moved = true;
    }
    if (!press.moved) {
      return;
    }
    // Dragging right pulls the line right, which brings earlier stops to the middle.
    const firstColumn = press.route[0].column;
    const lastColumn = press.route[press.route.length - 1].column;
    const wanted = press.startPosition - movedBy / STOP_SPACING;
    const clamped = Math.min(lastColumn, Math.max(firstColumn, wanted));
    press.position = clamped;
    setDragPosition(clamped);
    pick(nearestOnRoute(press.route, clamped));
  }

  function pressUp(event: PointerEvent<SVGSVGElement>) {
    const press = pressRef.current;
    pressRef.current = null;
    setDragPosition(null);
    if (press === null) {
      return;
    }
    if (press.moved) {
      fling(press, event.timeStamp);
      return;
    }
    const tappedTrain = (event.target as Element).closest("[data-trip-id]");
    const tappedTripId = tappedTrain?.getAttribute("data-trip-id");
    if (tappedTripId !== null && tappedTripId !== undefined) {
      onSelectTrain(tappedTripId);
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const column = (event.clientX - box.left - offsetX) / STOP_SPACING;
    const lane = (event.clientY - box.top - EDGE) / LANE_HEIGHT + layout.minLane;
    pick(nearestStop(layout, column, lane, LANE_HEIGHT / STOP_SPACING));
  }

  // A quick release carries the line on to a stop further along, with a longer glide.
  function fling(press: Press, releaseTime: number) {
    const heldStill = releaseTime - press.lastTime > FLING_STALE_MS;
    if (heldStill) {
      return;
    }
    const range = {
      firstColumn: press.route[0].column,
      lastColumn: press.route[press.route.length - 1].column,
      stopCount: press.route.length,
    };
    const target = flingColumn(press.position, press.velocity, range);
    if (target === null) {
      return;
    }
    const stop = nearestOnRoute(press.route, target);
    if (stop === null) {
      return;
    }
    setFlingMs(flingGlideMs(stop.column - press.position));
    pick(stop);
  }

  // Later moves (a key, a tap on the map) go back to the normal short glide. Trains inside
  // the group have their own transitions, so only the group's own end counts.
  function glideEnded(event: TransitionEvent<SVGGElement>) {
    if (event.target === event.currentTarget) {
      setFlingMs(null);
    }
  }

  function pressCancel() {
    pressRef.current = null;
    setDragPosition(null);
  }

  function keyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (anchor === null) {
      return;
    }
    const index = route.indexOf(anchor);
    let next: SliderStop | null = null;
    if (event.key === "ArrowRight") {
      next = route[Math.min(route.length - 1, index + 1)];
    } else if (event.key === "ArrowLeft") {
      next = route[Math.max(0, index - 1)];
    } else if (event.key === "ArrowUp") {
      next = stopInLane(layout, anchor.column, anchor.lane - 1);
    } else if (event.key === "ArrowDown") {
      next = stopInLane(layout, anchor.column, anchor.lane + 1);
    } else if (event.key === "Home") {
      next = route[0];
    } else if (event.key === "End") {
      next = route[route.length - 1];
    } else {
      return;
    }
    event.preventDefault();
    // Before a stop is picked, the first key picks the stop under the knob.
    if (selected === null) {
      next = anchor;
    }
    if (next !== null) {
      onSelectStation(next.stationId);
    }
  }

  // The stop under the knob, picked or not: the slider always says where it is.
  const name = stationName(anchor.stationId);
  const countText = `Stop ${route.indexOf(anchor) + 1} of ${route.length}`;
  const transfers = transfersAt(anchor.stationId);
  const color = lineColor(routeId);
  const placedTrains = placeSliderTrains(trains, routeId, layout, nowMs);

  let mapClass = "stop-slider__map";
  const mapStyle: CSSProperties = { transform: `translate(${offsetX}px, 0px)` };
  if (dragPosition !== null) {
    mapClass += " stop-slider__map--dragging";
  } else if (flingMs !== null) {
    mapClass += " stop-slider__map--flinging";
    mapStyle.transitionDuration = `${flingMs}ms`;
  }
  const knobY = stopY(layout, anchor.lane);

  return <div className="stop-slider">
    <div className="stop-slider__top">
      <LineMark routeId={routeId} size="medium" />
      <span className="stop-slider__name">{name}</span>
      {transfers.length > 0 && <LineMarks routeIds={transfers} />}
      <span className="stop-slider__count">{countText}</span>
    </div>
    <svg
      ref={svgRef}
      className="stop-slider__rail"
      height={height}
      role="slider"
      tabIndex={0}
      aria-label="Stop on the line"
      aria-valuemin={1}
      aria-valuemax={route.length}
      aria-valuenow={route.indexOf(anchor) + 1}
      aria-valuetext={name}
      onKeyDown={keyDown}
      onPointerDown={pressDown}
      onPointerMove={pressMove}
      onPointerUp={pressUp}
      onPointerCancel={pressCancel}
    >
      {width > 0 && <>
        <g ref={mapGroupRef} className={mapClass} style={mapStyle} onTransitionEnd={glideEnded}>
          <TrackMap layout={layout} color={color} />
          {placedTrains.map((placed) => <SliderTrain key={placed.train.tripId} layout={layout} placed={placed} color={color} />)}
        </g>
        {/* The knob's own group moves it. */}
        <g className="stop-slider__knob-spot" style={{ transform: `translate(${width / 2}px, ${knobY}px)` }}>
          <rect className="stop-slider__knob" x={-KNOB_HALF} y={-KNOB_HALF} width={KNOB_HALF * 2} height={KNOB_HALF * 2} rx={4} />
        </g>
      </>}
    </svg>
    <div className="stop-slider__ends">
      <span>‹ {stationName(route[0].stationId)}</span>
      <span>{stationName(route[route.length - 1].stationId)} ›</span>
    </div>
  </div>;
});
