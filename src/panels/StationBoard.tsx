import { useEffect, useState } from "react";
import { ApiHttpError, fetchArrivals } from "../api/client.ts";
import type { Arrival, Arrivals, Complex } from "../api/types.ts";
import { POLL_INTERVAL_MS, formatClockTime, formatMinutesAway, minutesUntil } from "../time.ts";
import { LineMark } from "./LineMark.tsx";
import { groupArrivals } from "./arrivalGroups.ts";
import type { ShownTimeSources } from "./arrivalGroups.ts";
import "./StationBoard.css";

type StationBoardProps = {
  complexId: string;
  station: Complex | null;
  isStale: boolean;
  nowMs: number;
  onClose: () => void;
};

type ArrivalTimeSlotProps = {
  arrival: Arrival;
  isPrimary: boolean;
  isStale: boolean;
  nowMs: number;
};

function ArrivalTimeSlot({ arrival, isPrimary, isStale, nowMs }: ArrivalTimeSlotProps) {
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

function stationRouteIds(station: Complex | null, arrivals: Arrivals | null): string[] {
  if (station !== null && station.routeIds.length > 0) {
    return station.routeIds;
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

export function StationBoard({
  complexId,
  station,
  isStale,
  nowMs,
  onClose,
}: StationBoardProps) {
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
        const result = await fetchArrivals(complexId);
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
  }, [complexId, retryToken]);

  let title = `Station ${complexId}`;
  if (arrivals !== null) {
    title = arrivals.name;
  } else if (station !== null) {
    title = station.name;
  }

  const routeIds = stationRouteIds(station, arrivals);
  let grouped = {
    groups: [] as ReturnType<typeof groupArrivals>["groups"],
    shownSources: { live: false, scheduled: false, unassigned: false },
  };
  if (arrivals !== null) {
    grouped = groupArrivals(arrivals.arrivals, nowMs);
  }

  return (
    <aside className="station-board" aria-label={`Arrivals for ${title}`}>
      <div className="station-board__header">
        <div className="station-board__heading">
          <h2 className="station-board__title">{title}</h2>
          {routeIds.length > 0 && (
            <div className="station-board__routes">
              {routeIds.map((routeId) => (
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

      <div className="station-board__body">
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
                  <span className="station-board__sign">{group.platformSign}</span>
                </div>
                <div className="station-board__times">
                  {group.arrivals.map((arrival, index) => (
                    <ArrivalTimeSlot
                      key={`${arrival.tripId}-${arrival.time}`}
                      arrival={arrival}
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
      </div>

      <ArrivalKey shownSources={grouped.shownSources} isStale={isStale} />
    </aside>
  );
}
