import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiHttpError, fetchArrivals } from "../api/client.ts";
import type { Arrival, Arrivals, Complex, Line } from "../api/types.ts";
import type { StationGroup } from "../stationGroups.ts";
import { POLL_INTERVAL_MS, formatClockTime, formatMinutesAway, minutesUntil } from "../time.ts";
import { LineMark } from "./LineMark.tsx";
import { buildPathsByRouteId, prepareArrivalGroups, selectArrivalGroups } from "./arrivalGroups.ts";
import type { DirectedRoutePaths, ShownTimeSources } from "./arrivalGroups.ts";
import "./StationBoard.css";

type StationBoardProps = {
  groupId: string;
  group: StationGroup | null;
  stationsLoaded: boolean;
  stationsError: boolean;
  lines: Line[];
  stationNames: Map<string, string>;
  isStale: boolean;
  nowMs: number;
  onClose: () => void;
};

type ArrivalTimeSlotProps = {
  arrival: Arrival;
  earlyEndName: string | null;
  isPrimary: boolean;
  isStale: boolean;
  nowMs: number;
};

function ArrivalTimeSlot({
  arrival,
  earlyEndName,
  isPrimary,
  isStale,
  nowMs,
}: ArrivalTimeSlotProps) {
  const minutes = minutesUntil(arrival.time, nowMs);
  const minutesText = formatMinutesAway(minutes);
  const clockText = formatClockTime(new Date(arrival.time));

  const isLive = arrival.source === "LIVE";

  let sourceTag: string | null = null;
  if (arrival.source === "SCHEDULED") {
    sourceTag = "schedule";
  } else if (arrival.source === "UNASSIGNED") {
    sourceTag = "planned";
  }

  let minutesClass = "station-board__minutes";
  if (isPrimary) {
    minutesClass = `${minutesClass} station-board__minutes--primary`;
  }
  if (isLive && isStale) {
    minutesClass = `${minutesClass} station-board__minutes--amber`;
  } else if (isLive) {
    minutesClass = `${minutesClass} station-board__minutes--live`;
  } else {
    minutesClass = `${minutesClass} station-board__minutes--timetable`;
  }

  return (
    <div className="station-board__slot">
      <span className={minutesClass}>{minutesText}</span>
      <span className="station-board__clock">{clockText}</span>
      {sourceTag !== null && <span className="station-board__tag">{sourceTag}</span>}
      {earlyEndName !== null && (
        <span className="station-board__early">ends {earlyEndName}</span>
      )}
    </div>
  );
}

type ArrivalKeyProps = {
  shownSources: ShownTimeSources;
  isStale: boolean;
};

function ArrivalKey({ shownSources, isStale }: ArrivalKeyProps) {
  const hasAny = shownSources.live || shownSources.scheduled || shownSources.unassigned;
  if (!hasAny) {
    return null;
  }

  let liveSampleClass = "station-board__key-sample station-board__key-sample--live";
  if (isStale) {
    liveSampleClass = "station-board__key-sample station-board__key-sample--amber";
  }

  return (
    <footer className="station-board__key" aria-label="Time key">
      {shownSources.live && (
        <span className="station-board__key-item">
          <span className={liveSampleClass}>5 min</span>
          <span className="station-board__key-label">Live train tracked by MTA</span>
        </span>
      )}
      {shownSources.scheduled && (
        <span className="station-board__key-item">
          <span className="station-board__key-sample station-board__key-sample--timetable">
            5 min
          </span>
          <span className="station-board__tag station-board__tag--inline">schedule</span>
          <span className="station-board__key-label">Timetable, no live update</span>
        </span>
      )}
      {shownSources.unassigned && (
        <span className="station-board__key-item">
          <span className="station-board__key-sample station-board__key-sample--timetable">
            5 min
          </span>
          <span className="station-board__tag station-board__tag--inline">planned</span>
          <span className="station-board__key-label">Timetable, no train yet</span>
        </span>
      )}
    </footer>
  );
}

function complexRouteIds(complex: Complex, arrivals: Arrivals | null): string[] {
  if (complex.routeIds.length > 0) {
    return complex.routeIds;
  }
  if (arrivals === null) {
    return [];
  }
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const arrival of arrivals.arrivals) {
    if (!seen.has(arrival.routeId)) {
      seen.add(arrival.routeId);
      ordered.push(arrival.routeId);
    }
  }
  return ordered;
}

function combineShownSources(
  complexes: Complex[],
  sourcesByComplex: Map<string, ShownTimeSources>,
): ShownTimeSources {
  const combined: ShownTimeSources = { live: false, scheduled: false, unassigned: false };
  for (const complex of complexes) {
    const sources = sourcesByComplex.get(complex.complexId);
    if (sources === undefined) {
      continue;
    }
    if (sources.live) {
      combined.live = true;
    }
    if (sources.scheduled) {
      combined.scheduled = true;
    }
    if (sources.unassigned) {
      combined.unassigned = true;
    }
  }
  return combined;
}

type ComplexArrivalsSectionProps = {
  complex: Complex;
  showLineHeader: boolean;
  pathsByRouteId: Map<string, DirectedRoutePaths>;
  stationNames: Map<string, string>;
  isStale: boolean;
  nowMs: number;
  onShownSourcesChange: (complexId: string, shownSources: ShownTimeSources) => void;
};

function ComplexArrivalsSection({
  complex,
  showLineHeader,
  pathsByRouteId,
  stationNames,
  isStale,
  nowMs,
  onShownSourcesChange,
}: ComplexArrivalsSectionProps) {
  const [arrivals, setArrivals] = useState<Arrivals | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setArrivals(null);
    setLoading(true);
    setError(null);

    async function loadArrivals() {
      try {
        const result = await fetchArrivals(complex.complexId);
        if (cancelled) {
          return;
        }
        setArrivals(result);
        setError(null);
        setLoading(false);
      } catch (err) {
        if (cancelled) {
          return;
        }
        if (err instanceof ApiHttpError && err.status === 404) {
          setError("Station not found. Check the station ID in the address or pick another station.");
        } else {
          setError("Could not load arrival times. Check that the subway server is running, then try again.");
        }
        setLoading(false);
      }
    }

    loadArrivals();
    const timerId = window.setInterval(loadArrivals, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [complex.complexId, retryToken]);

  const preparedArrivals = useMemo(() => {
    if (arrivals === null) {
      return [];
    }
    return prepareArrivalGroups(arrivals.arrivals, pathsByRouteId, stationNames);
  }, [arrivals, pathsByRouteId, stationNames]);

  const grouped = selectArrivalGroups(preparedArrivals, nowMs);

  const { live, scheduled, unassigned } = grouped.shownSources;
  useEffect(() => {
    onShownSourcesChange(complex.complexId, { live, scheduled, unassigned });
  }, [complex.complexId, live, scheduled, unassigned, onShownSourcesChange]);

  const content = (
    <>
      {loading && arrivals === null && (
        <p className="station-board__message">Loading arrival times...</p>
      )}

      {error !== null && arrivals === null && (
        <div className="station-board__error" role="alert">
          <p className="station-board__message">{error}</p>
          <button
            type="button"
            className="station-board__retry"
            onClick={() => setRetryToken((count) => count + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {error !== null && arrivals !== null && (
        <p className="station-board__refresh-warning" role="status">
          Could not refresh arrival times. Showing the last update.
        </p>
      )}

      {!loading && error === null && grouped.groups.length === 0 && (
        <p className="station-board__message">No trains due in the next hour.</p>
      )}

      {grouped.groups.length > 0 && (
        <ul className="station-board__groups">
          {grouped.groups.map((group) => (
            <li key={group.key} className="station-board__group">
              <div className="station-board__group-left">
                <LineMark routeId={group.routeId} size="large" />
                <div className="station-board__label">
                  <span className="station-board__sign">{group.platformSign}</span>
                  {group.showBranchEnd && group.branchEndName !== null && (
                    <span className="station-board__branch">to {group.branchEndName}</span>
                  )}
                </div>
              </div>
              <div className="station-board__times">
                {group.arrivals.map((item, index) => (
                  <ArrivalTimeSlot
                    key={`${item.arrival.tripId}-${item.arrival.time}`}
                    arrival={item.arrival}
                    earlyEndName={item.earlyEndName}
                    isPrimary={index === 0}
                    isStale={isStale}
                    nowMs={nowMs}
                  />
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );

  if (!showLineHeader) {
    return content;
  }

  const routeIds = complexRouteIds(complex, arrivals);
  return (
    <section className="station-board__section">
      {routeIds.length > 0 && (
        <h3 className="station-board__section-header">
          {routeIds.map((routeId) => (
            <LineMark key={routeId} routeId={routeId} size="small" />
          ))}
        </h3>
      )}
      {content}
    </section>
  );
}

export function StationBoard({
  groupId,
  group,
  stationsLoaded,
  stationsError,
  lines,
  stationNames,
  isStale,
  nowMs,
  onClose,
}: StationBoardProps) {
  const [sourcesByComplex, setSourcesByComplex] = useState<Map<string, ShownTimeSources>>(
    () => new Map(),
  );
  const pathsByRouteId = useMemo(() => buildPathsByRouteId(lines), [lines]);

  useEffect(() => {
    setSourcesByComplex(new Map());
  }, [groupId]);

  const handleShownSourcesChange = useCallback(
    (complexId: string, nextSources: ShownTimeSources) => {
      setSourcesByComplex((current) => {
        const previous = current.get(complexId);
        const unchanged =
          previous !== undefined &&
          previous.live === nextSources.live &&
          previous.scheduled === nextSources.scheduled &&
          previous.unassigned === nextSources.unassigned;
        if (unchanged) {
          return current;
        }
        const updated = new Map(current);
        updated.set(complexId, nextSources);
        return updated;
      });
    },
    [],
  );

  let title = `Station ${groupId}`;
  let complexes: Complex[] = [];
  if (group !== null) {
    title = group.name;
    complexes = group.complexes;
  }

  const isGrouped = complexes.length > 1;
  let headerRouteIds: string[] = [];
  if (!isGrouped && complexes.length === 1) {
    headerRouteIds = complexes[0].routeIds;
  }

  const combinedSources = combineShownSources(complexes, sourcesByComplex);

  let body = null;
  if (group !== null) {
    body = complexes.map((complex) => (
      <ComplexArrivalsSection
        key={complex.complexId}
        complex={complex}
        showLineHeader={isGrouped}
        pathsByRouteId={pathsByRouteId}
        stationNames={stationNames}
        isStale={isStale}
        nowMs={nowMs}
        onShownSourcesChange={handleShownSourcesChange}
      />
    ));
  } else if (!stationsLoaded) {
    body = <p className="station-board__message">Loading arrival times...</p>;
  } else if (stationsError) {
    body = (
      <div className="station-board__error" role="alert">
        <p className="station-board__message">
          Could not load arrival times. Check that the subway server is running and reload.
        </p>
      </div>
    );
  } else {
    body = (
      <div className="station-board__error" role="alert">
        <p className="station-board__message">
          Station not found. Check the station ID in the address or pick another station.
        </p>
      </div>
    );
  }

  return (
    <aside className="station-board" aria-label={`Arrivals for ${title}`}>
      <div className="station-board__header">
        <div className="station-board__heading">
          <h2 className="station-board__title">{title}</h2>
          {headerRouteIds.length > 0 && (
            <div className="station-board__routes">
              {headerRouteIds.map((routeId) => (
                <LineMark key={routeId} routeId={routeId} size="small" />
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          className="station-board__close"
          onClick={onClose}
          aria-label="Close station board"
        >
          ×
        </button>
      </div>

      <div className="station-board__body">{body}</div>

      <ArrivalKey shownSources={combinedSources} isStale={isStale} />
    </aside>
  );
}
