import { memo, useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import type { Train } from "../api/types.ts";
import { lineColor } from "../lineColors.ts";
import { classifyTrain } from "../trains/positionEstimate.ts";
import { TrainMarkerShape } from "../trains/TrainMarker.tsx";
import { trainHeading, trainNote } from "../trains/trainDescription.ts";
import { LineMarks } from "./LineMark.tsx";
import { stripTrainSpot } from "./lineStrip.ts";
import type { StripEdge, StripLayout, StripTrainSpot } from "./lineStrip.ts";
import type { StationInfo } from "./LineSheet.tsx";
import "./LineStrip.css";
import { distinctRouteIds } from "./stationSearch.ts";

// Sizes in pixels. Each lane is one bold line drawn like the map's: stops are white dots with an
// ink outline. Trains ride beside the line: on the left heading toward the first row, on the right
// toward the last, so the arrow and the side agree (design.md, Panels: the line strip).
const ROW_HEIGHT = 36;
const LANE_WIDTH = 44;
const LINE_WIDTH = 5;
const STOP_RADIUS = 5;
const MARKER_HALF = 6;
// Nose to tail; the car is 58% as tall, so it is 14 long by 8 wide on the strip.
const STRIP_TRAIN_LENGTH = 14;
const TRAIN_OFFSET = 13;
const STRIP_PADDING = 4;

type LineStripProps = {
  routeId: string;
  layout: StripLayout;
  rowOf: Map<string, number>;
  stationsById: Map<string, StationInfo>;
  trains: Train[];
  nowMs: number;
  isStale: boolean;
  selectedRow: number | null;
  onSelectRow: (row: number) => void;
  onSelectTrain: (tripId: string) => void;
};

function laneCenter(lane: number): number {
  return STRIP_PADDING + TRAIN_OFFSET + MARKER_HALF + lane * LANE_WIDTH;
}

function rowCenter(row: number): number {
  return row * ROW_HEIGHT + ROW_HEIGHT / 2;
}

function sideOffset(side: StripTrainSpot["side"]): number {
  if (side === "left") {
    return -TRAIN_OFFSET;
  }
  return TRAIN_OFFSET;
}

// Straight down within a lane. Between lanes, the bend sits next to the main-side row:
// right after a split, right before a merge.
function edgePath(edge: StripEdge): string {
  const fromX = laneCenter(edge.fromLane);
  const toX = laneCenter(edge.toLane);
  const fromY = rowCenter(edge.fromRow);
  const toY = rowCenter(edge.toRow);
  if (fromX === toX) {
    return `M ${fromX} ${fromY} L ${toX} ${toY}`;
  }
  const bend = ROW_HEIGHT;
  if (edge.toLane > edge.fromLane) {
    const middle = fromY + bend / 2;
    return `M ${fromX} ${fromY} C ${fromX} ${middle} ${toX} ${middle} ${toX} ${fromY + bend} L ${toX} ${toY}`;
  }
  const middle = toY - bend / 2;
  return `M ${fromX} ${fromY} L ${fromX} ${toY - bend} C ${fromX} ${middle} ${toX} ${middle} ${toX} ${toY}`;
}

type StripTrainProps = {
  train: Train;
  spot: StripTrainSpot;
  color: string;
  isLive: boolean;
  nowMs: number;
  onSelect: () => void;
};

// The map's train car, drawn small: nose up for the left track, nose down for the right.
function StripTrain({ train, spot, color, isLive, nowMs, onSelect }: StripTrainProps) {
  const x = laneCenter(spot.lane) + sideOffset(spot.side);
  const y = rowCenter(spot.row);
  let angle = 90;
  if (spot.side === "left") {
    angle = -90;
  }
  let className = "line-strip__train";
  let label = trainHeading(train);
  if (!isLive) {
    className += " line-strip__train--hollow";
    label = `${label}. ${trainNote(train, nowMs)}`;
  }
  const half = MARKER_HALF;
  return <g
    className={className}
    style={{ transform: `translate(${x}px, ${y}px) rotate(${angle}deg)` }}
    onClick={onSelect}
    role="button"
    aria-label={label}
  >
    <title>{label}</title>
    <rect className="line-strip__train-hit" x={-half * 2} y={-half * 2} width={half * 4} height={half * 4} />
    <TrainMarkerShape length={STRIP_TRAIN_LENGTH} color={color} isHollow={!isLive} dash="2.5 2" />
  </g>;
}

type PlacedStripTrain = { train: Train; spot: StripTrainSpot; isLive: boolean };

function placeTrains(trains: Train[], routeId: string, layout: StripLayout, rowOf: Map<string, number>, nowMs: number): PlacedStripTrain[] {
  const placed: PlacedStripTrain[] = [];
  for (const train of trains) {
    if (train.routeId !== routeId) {
      continue;
    }
    const spot = stripTrainSpot(train, layout, rowOf, nowMs);
    if (spot === null) {
      continue;
    }
    placed.push({ train, spot, isLive: classifyTrain(train, nowMs) === "live" });
  }
  return placed;
}

// Express variants fold into their line (7X shows as 7) so the row has room for the station name.
function transferRouteIds(info: StationInfo, routeId: string): string[] {
  const others: string[] = [];
  for (const otherRouteId of distinctRouteIds(info.complex.routeIds)) {
    if (otherRouteId !== routeId) {
      others.push(otherRouteId);
    }
  }
  return others;
}

type StripTracksProps = {
  layout: StripLayout;
  color: string;
};

// memo: tracks and station dots stay fixed across the 1-second clock and train polls.
const StripTracks = memo(function StripTracks({ layout, color }: StripTracksProps) {
  const tracks = [];
  for (const edge of layout.edges) {
    const key = `${edge.fromRow}-${edge.toRow}`;
    tracks.push(<path key={key} d={edgePath(edge)} />);
  }

  const dots = [];
  for (let row = 0; row < layout.rows.length; row += 1) {
    const x = laneCenter(layout.rows[row].lane);
    const y = rowCenter(row);
    dots.push(<circle key={row} cx={x} cy={y} r={STOP_RADIUS} />);
  }

  return <>
    <g stroke={color} strokeWidth={LINE_WIDTH} className="line-strip__track">{tracks}</g>
    <g className="line-strip__dots">{dots}</g>
  </>;
});

type StripRowsProps = {
  routeId: string;
  layout: StripLayout;
  width: number;
  stationsById: Map<string, StationInfo>;
  selectedRow: number | null;
  onSelectRow: (row: number) => void;
};

// memo: station rows only change when the line, station data, or selected row changes,
// not on every 1-second clock tick.
const StripRows = memo(function StripRows({
  routeId, layout, width, stationsById, selectedRow, onSelectRow,
}: StripRowsProps) {
  const listRef = useRef<HTMLOListElement>(null);

  // Keep the stop the slider points at in view.
  useEffect(() => {
    if (selectedRow === null) {
      return;
    }
    const item = listRef.current?.children[selectedRow];
    item?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedRow]);

  return <ol ref={listRef} className="line-strip__rows">
    {layout.rows.map((row, index) => {
      const station = stationsById.get(row.stationId);
      let name = row.stationId;
      let others: string[] = [];
      if (station !== undefined) {
        name = station.station.name;
        others = transferRouteIds(station, routeId);
      }
      let className = "line-strip__row";
      if (index === selectedRow) {
        className += " line-strip__row--selected";
      }
      return <li key={row.stationId} className={className}>
        <button type="button" className="line-strip__row-button" onClick={() => onSelectRow(index)}>
          <span className="line-strip__name">{name}</span>
          {others.length > 0 && <span className="line-strip__transfers">
            <LineMarks routeIds={others} />
          </span>}
        </button>
      </li>;
    })}
  </ol>;
});

export function LineStrip({
  routeId, layout, rowOf, stationsById, trains, nowMs, isStale, selectedRow, onSelectRow, onSelectTrain,
}: LineStripProps) {
  const color = lineColor(routeId);
  const width = laneCenter(layout.laneCount - 1) + TRAIN_OFFSET + MARKER_HALF + STRIP_PADDING;
  const height = layout.rows.length * ROW_HEIGHT;
  const placed = placeTrains(trains, routeId, layout, rowOf, nowMs);

  const sonars = [];
  for (const { train, spot, isLive } of placed) {
    if (isLive && train.status === "STOPPED_AT") {
      const x = laneCenter(spot.lane) + sideOffset(spot.side);
      // Moved by a transform with the train's own 1s glide, so the pulse arrives with the train
      // instead of jumping to the stop ahead of it.
      sonars.push(<div key={train.tripId} className="line-strip__sonar-spot" style={{ transform: `translate(${x}px, ${rowCenter(spot.row)}px)` }}>
        <span className="line-strip__sonar" />
      </div>);
    }
  }

  let sonarClass = "line-strip__sonars";
  if (isStale) {
    sonarClass += " line-strip__sonars--stale";
  }

  // The pulses are HTML rings in their own layer, not SVG: the browser animates them on the
  // graphics card, so the tall strip and the rows under it don't repaint every frame.
  return <div className="line-strip" style={{ "--strip-width": `${width}px` } as CSSProperties}>
    <div className={sonarClass} aria-hidden="true">{sonars}</div>
    <svg className="line-strip__tracks" width={width} height={height}>
      <StripTracks layout={layout} color={color} />
      <g>
        {placed.map(({ train, spot, isLive }) => <StripTrain
          key={train.tripId}
          train={train}
          spot={spot}
          color={color}
          isLive={isLive}
          nowMs={nowMs}
          onSelect={() => onSelectTrain(train.tripId)}
        />)}
      </g>
    </svg>
    <StripRows
      routeId={routeId}
      layout={layout}
      width={width}
      stationsById={stationsById}
      selectedRow={selectedRow}
      onSelectRow={onSelectRow}
    />
  </div>;
}
