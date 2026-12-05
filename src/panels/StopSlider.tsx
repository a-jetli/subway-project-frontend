import { memo, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, RefObject } from "react";
import { LineMark } from "./LineMark.tsx";
import { findStop, nearestOnRoute, nearestStop, routeThrough, stopInLane } from "./sliderLayout.ts";
import type { SliderLayout, SliderStop } from "./sliderLayout.ts";
import "./StopSlider.css";

type StopSliderProps = {
  routeId: string;
  layout: SliderLayout;
  stationName: (stationId: string) => string;
  selectedStationId: string | null;
  onSelectStation: (stationId: string) => void;
};

// The rail is zoomed in: every stop gets STOP_SPACING pixels, so a long line runs past the
// panel's edges and scrolls. The knob stays in the middle and the line slides under it.
const STOP_SPACING = 26;
const LANE_HEIGHT = 16;
const EDGE = 10;
const KNOB_HALF = 8;
// A press that moves less than this is a tap on a stop, not a drag.
const TAP_SLOP = 4;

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

type TrackMapProps = { layout: SliderLayout };

// memo: the whole line is drawn once at its zoomed size; dragging only slides it sideways.
const TrackMap = memo(function TrackMap({ layout }: TrackMapProps) {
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
  const ticks = [];
  for (const stop of layout.stops) {
    ticks.push(<circle key={stop.stationId} cx={stopX(stop.column)} cy={stopY(layout, stop.lane)} r={2.5} />);
  }
  return <>
    <g className="stop-slider__tracks">{tracks}</g>
    <g className="stop-slider__ticks">{ticks}</g>
  </>;
});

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
// whole drag so crossing a fork never switches prongs mid-drag.
type Press = { startX: number; startPosition: number; route: SliderStop[]; moved: boolean };

// design.md, Interactions: the stop slider, drawn as the line's own track map, zoomed in
// around the picked stop. Drag to slide along the route the knob is on; tap any stop,
// including one on a prong, to jump there. Arrow keys step along the route, up and down
// hop onto the prong above or below, Home and End jump to the route's ends.
// memo: skips App's 1-second clock and train polls, since the slider depends on neither.
export const StopSlider = memo(function StopSlider({ routeId, layout, stationName, selectedStationId, onSelectStation }: StopSliderProps) {
  const [svgRef, width] = useRailWidth();
  const pressRef = useRef<Press | null>(null);
  // Where the knob sits, in columns, while a drag is under way; null otherwise.
  const [dragPosition, setDragPosition] = useState<number | null>(null);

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

  function pressDown(event: PointerEvent<SVGSVGElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    pressRef.current = { startX: event.clientX, startPosition: position, route, moved: false };
  }

  function pressMove(event: PointerEvent<SVGSVGElement>) {
    const press = pressRef.current;
    if (press === null) {
      return;
    }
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
    setDragPosition(clamped);
    pick(nearestOnRoute(press.route, clamped));
  }

  function pressUp(event: PointerEvent<SVGSVGElement>) {
    const press = pressRef.current;
    pressRef.current = null;
    setDragPosition(null);
    if (press === null || press.moved) {
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const column = (event.clientX - box.left - offsetX) / STOP_SPACING;
    const lane = (event.clientY - box.top - EDGE) / LANE_HEIGHT + layout.minLane;
    pick(nearestStop(layout, column, lane, LANE_HEIGHT / STOP_SPACING));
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

  let name = "Slide along the line";
  let countText = `${route.length} stops`;
  if (selected !== null) {
    name = stationName(selected.stationId);
    countText = `stop ${route.indexOf(anchor) + 1} of ${route.length}`;
  }

  let mapClass = "stop-slider__map";
  if (dragPosition !== null) {
    mapClass += " stop-slider__map--dragging";
  }
  let knobClass = "stop-slider__knob";
  if (selected === null) {
    knobClass += " stop-slider__knob--unset";
  }
  if (dragPosition !== null) {
    knobClass += " stop-slider__knob--dragging";
  }
  const knobY = stopY(layout, anchor.lane);

  return <div className="stop-slider">
    <div className="stop-slider__top">
      <LineMark routeId={routeId} size="medium" />
      <span className="stop-slider__name">{name}</span>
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
        <g className={mapClass} style={{ transform: `translate(${offsetX}px, 0px)` }}>
          <TrackMap layout={layout} />
        </g>
        {/* The knob's own group moves it; the inner square only grows while dragging. */}
        <g className="stop-slider__knob-spot" style={{ transform: `translate(${width / 2}px, ${knobY}px)` }}>
          <rect className={knobClass} x={-KNOB_HALF} y={-KNOB_HALF} width={KNOB_HALF * 2} height={KNOB_HALF * 2} rx={5} />
        </g>
      </>}
    </svg>
    <div className="stop-slider__ends">
      <span>{stationName(route[0].stationId)}</span>
      <span>{stationName(route[route.length - 1].stationId)}</span>
    </div>
  </div>;
});
