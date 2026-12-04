import type { Complex, Station, Train } from "../api/types.ts";
import { lineColor } from "../lineColors.ts";
import { LineMark } from "./LineMark.tsx";
import { LineStrip } from "./LineStrip.tsx";
import type { StripLayout } from "./lineStrip.ts";
import "./Sheet.css";

export type StationInfo = { station: Station; complex: Complex };

type LineSheetProps = {
  routeId: string;
  endpoints: string;
  statusText: string;
  layout: StripLayout;
  rowOf: Map<string, number>;
  stationsById: Map<string, StationInfo>;
  trains: Train[];
  nowMs: number;
  isStale: boolean;
  selectedRow: number | null;
  onSelectRow: (row: number) => void;
  onSelectTrain: (tripId: string) => void;
  onClose: () => void;
};

function stationName(stationId: string, stationsById: Map<string, StationInfo>): string {
  const info = stationsById.get(stationId);
  if (info === undefined) {
    return stationId;
  }
  return info.station.name;
}

type KeyProps = { color: string; firstName: string; lastName: string };

function LineSheetKey({ color, firstName, lastName }: KeyProps) {
  return <footer className="sheet__key" aria-label="Strip key">
    <span className="sheet__key-item">
      <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true"><path d="M -4 3 L 0 -3 L 4 3 Z" fill="currentColor" /></svg>
      Left track: trains toward {firstName}
    </span>
    <span className="sheet__key-item">
      <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true"><path d="M -4 -3 L 0 3 L 4 -3 Z" fill="currentColor" /></svg>
      Right track: trains toward {lastName}
    </span>
    <span className="sheet__key-item">
      <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
        <circle r="6" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <rect x="-4" y="-4" width="8" height="8" rx="1.5" fill={color} />
      </svg>
      On a station, ringed: stopped there
    </span>
    <span className="sheet__key-item">
      <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true"><rect x="-4" y="-4" width="8" height="8" rx="1.5" fill={color} /></svg>
      Between stations: estimated from its times
    </span>
    <span className="sheet__key-item">
      <svg width="14" height="14" viewBox="-7 -7 14 14" aria-hidden="true">
        <rect x="-4" y="-4" width="8" height="8" rx="1.5" fill="none" stroke={color} strokeWidth="1.5" strokeDasharray="2.5 2" />
      </svg>
      Hollow: not heard from in two hours, or no train yet
    </span>
  </footer>;
}

// design.md, Panels: the line sheet with the two-track strip.
export function LineSheet({
  routeId, endpoints, statusText, layout, rowOf, stationsById, trains, nowMs, isStale,
  selectedRow, onSelectRow, onSelectTrain, onClose,
}: LineSheetProps) {
  const firstName = stationName(layout.rows[0].stationId, stationsById);
  const lastName = stationName(layout.rows[layout.rows.length - 1].stationId, stationsById);

  return <aside className="sheet" aria-label={`Line ${routeId}`}>
    <div className="sheet__header">
      <div className="sheet__heading">
        <div className="sheet__title-row">
          <LineMark routeId={routeId} size="large" />
          <h2 className="sheet__title">{endpoints}</h2>
        </div>
        <p className="sheet__subtitle">{statusText}</p>
      </div>
      <div className="sheet__buttons">
        <button type="button" className="sheet__button sheet__button--close" onClick={onClose} aria-label="Close line">×</button>
      </div>
    </div>
    <div className="sheet__body">
      <LineStrip
        routeId={routeId}
        layout={layout}
        rowOf={rowOf}
        stationsById={stationsById}
        trains={trains}
        nowMs={nowMs}
        isStale={isStale}
        selectedRow={selectedRow}
        onSelectRow={onSelectRow}
        onSelectTrain={onSelectTrain}
      />
      <p className="sheet__note">Tap a train to see what we know about it.</p>
    </div>
    <LineSheetKey color={lineColor(routeId)} firstName={firstName} lastName={lastName} />
  </aside>;
}
