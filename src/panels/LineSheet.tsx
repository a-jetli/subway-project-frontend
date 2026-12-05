import type { Complex, Station, Train } from "../api/types.ts";
import { LineMark } from "./LineMark.tsx";
import { LineStrip } from "./LineStrip.tsx";
import type { StripLayout } from "./lineStrip.ts";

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

// design.md, Panels: the line sheet with the two-track strip.
export function LineSheet({
  routeId, endpoints, statusText, layout, rowOf, stationsById, trains, nowMs, isStale,
  selectedRow, onSelectRow, onSelectTrain, onClose,
}: LineSheetProps) {
  return <aside className="panel" aria-label={`Line ${routeId}`}>
    <div className="panel__header">
      <div className="panel__heading">
        <div className="panel__title-row">
          <LineMark routeId={routeId} size="large" />
          <h2 className="panel__title">{endpoints}</h2>
        </div>
        <p className="panel__subtitle">{statusText}</p>
      </div>
      <div className="panel__buttons">
        <button type="button" className="panel__close" onClick={onClose} aria-label="Close line">×</button>
      </div>
    </div>
    <div className="panel__body">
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
    </div>
  </aside>;
}
