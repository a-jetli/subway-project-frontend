import { memo, useMemo } from "react";
import type { CSSProperties } from "react";
import { lineLabel } from "../lineColors.ts";
import type { Insets } from "./camera.ts";
import { visibleComplexes } from "./stationLabels.ts";
import type { MapStation } from "./stationLabels.ts";
import "./StationButtons.css";

type StationButtonsProps = {
  stations: MapStation[];
  // The map's current zoom-step scale, or null before the map has drawn.
  scale: number | null;
  focusedRouteId: string | null;
  selectedComplexId: string | null;
  insets: Insets;
  onSelectComplex: (complexId: string) => void;
};

function stationButtonLabel(station: MapStation): string {
  const labels: string[] = [];
  const seen = new Set<string>();
  for (const routeId of station.complexRouteIds) {
    const label = lineLabel(routeId);
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  if (labels.length === 0) {
    return station.name;
  }
  return `${station.name} (${labels.join(", ")})`;
}

export const StationButtons = memo(function StationButtons({
  stations,
  scale,
  focusedRouteId,
  selectedComplexId,
  insets,
  onSelectComplex,
}: StationButtonsProps) {
  const shown = useMemo(() => {
    if (scale === null) {
      return [];
    }
    return visibleComplexes(stations, scale, focusedRouteId);
  }, [stations, scale, focusedRouteId]);

  if (shown.length === 0) {
    return null;
  }

  const focusStyle = {
    "--station-focus-top": `${insets.top + 12}px`,
    "--station-focus-left": `calc(${insets.left}px + (100vw - ${insets.left + insets.right}px) / 2)`,
  } as CSSProperties;

  return (
    <nav className="station-buttons" aria-label="Stations on the map" style={focusStyle}>
      {shown.map((station) => {
        let current: "true" | undefined;
        if (station.complexId === selectedComplexId) {
          current = "true";
        }
        return (
          <button
            key={station.complexId}
            type="button"
            className="station-buttons__item"
            aria-current={current}
            onClick={() => onSelectComplex(station.complexId)}
          >
            {stationButtonLabel(station)}
          </button>
        );
      })}
    </nav>
  );
});
