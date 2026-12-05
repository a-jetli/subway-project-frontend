import { memo, useEffect, useRef } from "react";
import type { Train } from "../api/types.ts";
import { lineColor } from "../lineColors.ts";
import { classifyTrain } from "../trains/positionEstimate.ts";
import { trainHeading } from "../trains/trainDescription.ts";
import { LineMark } from "./LineMark.tsx";
import { stripTrainSpot } from "./lineStrip.ts";
import type { StripEdge, StripLayout, StripTrainSpot } from "./lineStrip.ts";
import type { StationInfo } from "./LineSheet.tsx";
import "./LineStrip.css";

// Sizes in pixels. Each lane holds two tracks: the left one toward the first row, the
// right one toward the last (design.md, Panels: the two-track strip).
const ROW_HEIGHT = 32;
const LANE_WIDTH = 30;
const TRACK_OFFSET = 6;
const STRIP_PADDING = 12;
const MARKER_HALF = 5;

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
  return STRIP_PADDING + TRACK_OFFSET + lane * LANE_WIDTH;
}

function rowCenter(row: number): number {
  return row * ROW_HEIGHT + ROW_HEIGHT / 2;
}

function sideOffset(side: StripTrainSpot["side"]): number {
  if (side === "left") {
    return -TRACK_OFFSET;
  }
  return TRACK_OFFSET;
}

// Straight down within a lane. Between lanes, the bend sits next to the main-side row:
// right after a split, right before a merge.
function edgePath(edge: StripEdge, offset: number): string {
  const fromX = laneCenter(edge.fromLane) + offset;
  const toX = laneCenter(edge.toLane) + offset;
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
  onSelect: () => void;
};

// The map's train block, drawn small: an arrow up for the left track, down for the right.
function StripTrain({ train, spot, color, isLive, onSelect }: StripTrainProps) {
  const x = laneCenter(spot.lane) + sideOffset(spot.side);
  const y = rowCenter(spot.row);
  let angle = 90;
  if (spot.side === "left") {
    angle = -90;
  }
  let className = "line-strip__train";
  let fill = color;
  let arrowFill = "var(--color-ink)";
  if (!isLive) {
    className += " line-strip__train--hollow";
    fill = "var(--color-ink)";
    arrowFill = color;
  }
  const half = MARKER_HALF;
  return <g
    className={className}
    style={{ transform: `translate(${x}px, ${y}px) rotate(${angle}deg)` }}
    onClick={onSelect}
    role="button"
    aria-label={trainHeading(train)}
  >
    <rect className="line-strip__train-hit" x={-half * 2} y={-half * 2} width={half * 4} height={half * 4} />
    <rect className="line-strip__train-block" x={-half} y={-half} width={half * 2} height={half * 2} rx={1.5} fill={fill} stroke={color} />
    <path d={`M ${-half * 0.35} ${-half * 0.6} L ${half * 0.55} 0 L ${-half * 0.35} ${half * 0.6} Z`} fill={arrowFill} />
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

function transferRouteIds(info: StationInfo, routeId: string): string[] {
  const others: string[] = [];
  for (const otherRouteId of info.complex.routeIds) {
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
    tracks.push(<path key={`${key}-left`} d={edgePath(edge, -TRACK_OFFSET)} />);
    tracks.push(<path key={`${key}-right`} d={edgePath(edge, TRACK_OFFSET)} />);
  }

  const dots = [];
  for (let row = 0; row < layout.rows.length; row += 1) {
    const x = laneCenter(layout.rows[row].lane);
    const y = rowCenter(row);
    dots.push(<circle key={`${row}-left`} cx={x - TRACK_OFFSET} cy={y} r={2.5} />);
    dots.push(<circle key={`${row}-right`} cx={x + TRACK_OFFSET} cy={y} r={2.5} />);
  }

  return <>
    <g stroke={color} className="line-strip__track">{tracks}</g>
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

  return <ol ref={listRef} className="line-strip__rows" style={{ paddingLeft: width }}>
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
          <span className="line-strip__transfers">
            {others.map((otherRouteId) => <LineMark key={otherRouteId} routeId={otherRouteId} size="small" />)}
          </span>
        </button>
      </li>;
    })}
  </ol>;
});

export function LineStrip({
  routeId, layout, rowOf, stationsById, trains, nowMs, isStale, selectedRow, onSelectRow, onSelectTrain,
}: LineStripProps) {
  const color = lineColor(routeId);
  const width = laneCenter(layout.laneCount - 1) + TRACK_OFFSET + STRIP_PADDING;
  const height = layout.rows.length * ROW_HEIGHT;
  const placed = placeTrains(trains, routeId, layout, rowOf, nowMs);

  const sonars = [];
  for (const { train, spot, isLive } of placed) {
    if (isLive && train.status === "STOPPED_AT") {
      const x = laneCenter(spot.lane) + sideOffset(spot.side);
      sonars.push(<circle key={train.tripId} className="line-strip__sonar" cx={x} cy={rowCenter(spot.row)} r={6} />);
    }
  }

  let sonarClass = "line-strip__sonars";
  if (isStale) {
    sonarClass += " line-strip__sonars--stale";
  }

  return <div className="line-strip">
    <svg className="line-strip__tracks" width={width} height={height}>
      <StripTracks layout={layout} color={color} />
      <g className={sonarClass}>{sonars}</g>
      <g>
        {placed.map(({ train, spot, isLive }) => <StripTrain
          key={train.tripId}
          train={train}
          spot={spot}
          color={color}
          isLive={isLive}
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
