import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  fetchLines,
  fetchRoutes,
  fetchStations,
  fetchStatus,
  fetchTrains,
} from "./api/client.ts";
import type { Complex, Line, Route, Status, Train } from "./api/types.ts";
import { FeedStatusCard } from "./panels/FeedStatusCard.tsx";
import { LineList } from "./panels/LineList.tsx";
import { LineSheet } from "./panels/LineSheet.tsx";
import type { StationInfo } from "./panels/LineSheet.tsx";
import { StationBoard } from "./panels/StationBoard.tsx";
import { StationSearch } from "./panels/StationSearch.tsx";
import { StopSlider } from "./panels/StopSlider.tsx";
import { TrainSheet } from "./panels/TrainSheet.tsx";
import { buildLineRows } from "./panels/lineSummary.ts";
import type { LineRowSummary } from "./panels/lineSummary.ts";
import { stripLayout, stripRowsByStation } from "./panels/lineStrip.ts";
import type { StripLayout } from "./panels/lineStrip.ts";
import { sliderLayout } from "./panels/sliderLayout.ts";
import type { SliderLayout } from "./panels/sliderLayout.ts";
import { estimateProgress, stationIdForStop } from "./trains/positionEstimate.ts";
import { POLL_INTERVAL_MS, computeFeedFreshness } from "./time.ts";
import { MapView } from "./map/MapView.tsx";
import type { MapViewHandle } from "./map/MapView.tsx";
import type { Insets } from "./map/camera.ts";
import { StationButtons } from "./map/StationButtons.tsx";
import { SubwayLayer } from "./map/SubwayLayer.tsx";
import { coordinateBounds, routeBounds } from "./map/subwayData.ts";
import { junctionComplexIds, mapStations } from "./map/stationLabels.ts";
import type { Coordinates } from "./map/webMercator.ts";
import "./App.css";

// Camera moves for the stop slider (design.md, Interactions) and a tapped train. Each keeps
// the current zoom unless it is further out than these camera scales.
const STOP_FLIGHT_MS = 420;
const TRAIN_FLIGHT_MS = 620;
const STOP_MINIMUM_ZOOM = 0.15;
const TRAIN_MINIMUM_ZOOM = 0.3;

function readInitialStationFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const stationParam = params.get("station");
  if (stationParam === null) {
    return null;
  }
  const trimmed = stationParam.trim();
  if (trimmed.length === 0) {
    return null;
  }
  return trimmed;
}

function writeStationToUrl(complexId: string | null): void {
  const url = new URL(window.location.href);
  if (complexId === null) {
    url.searchParams.delete("station");
  } else {
    url.searchParams.set("station", complexId);
  }
  window.history.replaceState(null, "", url.toString());
}

function buildStationsById(complexes: Complex[]): Map<string, StationInfo> {
  const stationsById = new Map<string, StationInfo>();
  for (const complex of complexes) {
    for (const station of complex.stations) {
      stationsById.set(station.stationId, { station, complex });
    }
  }
  return stationsById;
}

function findLine(lines: Line[], routeId: string | null): Line | null {
  for (const line of lines) {
    if (line.routeId === routeId) {
      return line;
    }
  }
  return null;
}

function findTrain(trains: Train[], tripId: string | null): Train | null {
  for (const train of trains) {
    if (train.tripId === tripId) {
      return train;
    }
  }
  return null;
}

function findLineRow(rows: LineRowSummary[], routeId: string): LineRowSummary | null {
  for (const row of rows) {
    if (row.routeId === routeId) {
      return row;
    }
  }
  return null;
}

function stationCoordinates(stationId: string, stationsById: Map<string, StationInfo>): Coordinates | null {
  const info = stationsById.get(stationId);
  if (info === undefined) {
    return null;
  }
  return { latitude: info.station.latitude, longitude: info.station.longitude };
}

// Where to point the camera for a tapped train: its estimated spot between two stations,
// or the station it reported.
function trainCoordinates(train: Train, stationsById: Map<string, StationInfo>, nowMs: number): Coordinates | null {
  const estimate = estimateProgress(train, nowMs);
  if (estimate.kind === "between") {
    const from = stationCoordinates(estimate.fromStationId, stationsById);
    const to = stationCoordinates(estimate.toStationId, stationsById);
    if (from !== null && to !== null) {
      return {
        latitude: from.latitude + (to.latitude - from.latitude) * estimate.progress,
        longitude: from.longitude + (to.longitude - from.longitude) * estimate.progress,
      };
    }
  }
  return stationCoordinates(stationIdForStop(train.stopId), stationsById);
}

function findComplexById(stations: Complex[], complexId: string | null): Complex | null {
  if (complexId === null) {
    return null;
  }
  for (const station of stations) {
    if (station.complexId === complexId) {
      return station;
    }
  }
  return null;
}

export default function App() {
  const mapRef = useRef<MapViewHandle>(null);
  const leftColumnRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState<Insets>(() => {
    if (window.innerWidth < 700) {
      return { top: 148, right: 0, bottom: 96, left: 0 };
    }
    return { top: 0, right: 0, bottom: 64, left: 344 };
  });
  const [bottomBarHeight, setBottomBarHeight] = useState<number>(52);
  const [phoneCreditHeight, setPhoneCreditHeight] = useState<number>(26);
  const [isLineListOpen, setIsLineListOpen] = useState<boolean>(() => window.innerWidth >= 700);
  const [focusedRouteId, setFocusedRouteId] = useState<string | null>(null);
  const [hoveredRouteId, setHoveredRouteId] = useState<string | null>(null);
  const [mapScale, setMapScale] = useState<number | null>(null);
  const [selectedComplexId, setSelectedComplexId] = useState<string | null>(
    readInitialStationFromUrl,
  );
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  // The focused line's stop that the stop slider points at, ringed on the map.
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);

  const [routes, setRoutes] = useState<Route[]>([]);
  const [routesLoading, setRoutesLoading] = useState<boolean>(true);
  const [routesError, setRoutesError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [stations, setStations] = useState<Complex[]>([]);

  const [trains, setTrains] = useState<Train[]>([]);
  const [trainsLoaded, setTrainsLoaded] = useState<boolean>(false);

  const [status, setStatus] = useState<Status | null>(null);
  const [statusFetchedAtMs, setStatusFetchedAtMs] = useState<number | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  // The camera effect reads trains through this ref, so a train poll never moves the camera.
  const trainsRef = useRef<Train[]>(trains);
  trainsRef.current = trains;
  // The line's camera fit skips when a tapped train already moved the camera.
  const selectedTripIdRef = useRef<string | null>(selectedTripId);
  selectedTripIdRef.current = selectedTripId;

  useEffect(() => {
    const timerId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timerId);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    fetchRoutes()
      .then((loadedRoutes) => {
        if (cancelled) {
          return;
        }
        setRoutes(loadedRoutes);
        setRoutesError(null);
        setRoutesLoading(false);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setRoutesError(
          "Could not load subway lines. Check that the backend is running on port 8080 and reload.",
        );
        setRoutesLoading(false);
      });

    fetchStations()
      .then((loadedStations) => {
        if (!cancelled) {
          setStations(loadedStations);
        }
      })
      .catch(() => {
        // Line endpoints fall back to route longName when station names are unavailable.
      });

    fetchLines()
      .then((loadedLines) => {
        if (!cancelled) {
          setLines(loadedLines);
        }
      })
      .catch(() => {
        // /api/lines is new; fall back to route.longName if it fails.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    function pollLiveFeeds() {
      fetchStatus()
        .then((loadedStatus) => {
          if (cancelled) {
            return;
          }
          setStatus(loadedStatus);
          setStatusFetchedAtMs(Date.now());
          setStatusError(null);
        })
        .catch(() => {
          if (cancelled) {
            return;
          }
          setStatusError("Server cannot be reached");
        });

      fetchTrains()
        .then((loadedTrains) => {
          if (cancelled) {
            return;
          }
          setTrains(loadedTrains);
          setTrainsLoaded(true);
        })
        .catch(() => {
          // Keep the last train count if a single poll fails.
        });
    }

    pollLiveFeeds();
    const timerId = window.setInterval(pollLiveFeeds, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, []);

  useEffect(() => {
    writeStationToUrl(selectedComplexId);
  }, [selectedComplexId]);

  const stationsById = useMemo(() => buildStationsById(stations), [stations]);
  const focusedLine = findLine(lines, focusedRouteId);
  const focusedLayout = useMemo<StripLayout | null>(() => {
    if (focusedLine === null) {
      return null;
    }
    const layout = stripLayout(focusedLine);
    if (layout.rows.length === 0) {
      return null;
    }
    return layout;
  }, [focusedLine]);
  const focusedRowOf = useMemo(() => {
    if (focusedLayout === null) {
      return new Map<string, number>();
    }
    return stripRowsByStation(focusedLayout);
  }, [focusedLayout]);
  const focusedSlider = useMemo<SliderLayout | null>(() => {
    if (focusedLine === null || focusedLayout === null) {
      return null;
    }
    return sliderLayout(focusedLine);
  }, [focusedLine, focusedLayout]);

  useEffect(() => {
    function measurePanels() {
      const left = leftColumnRef.current?.getBoundingClientRect();
      const sheet = sheetRef.current?.getBoundingClientRect();
      const bottomBar = document.querySelector(".map-view__bottom");
      const bottomLeft = document.querySelector(".map-view__bottom-left");
      const credit = document.querySelector(".map-view__credit");
      const stopSlider = document.querySelector(".stop-slider");
      const sliderHeight = stopSlider?.getBoundingClientRect().height ?? 0;
      const bottomRect = bottomBar?.getBoundingClientRect();
      const bottomLeftHeight = bottomLeft?.getBoundingClientRect().height ?? 52;
      const bottomTotalHeight = bottomRect?.height ?? bottomLeftHeight;
      const creditHeight = credit?.getBoundingClientRect().height ?? 26;

      setBottomBarHeight(Math.ceil(Math.max(bottomLeftHeight, bottomTotalHeight)));
      setPhoneCreditHeight(Math.ceil(creditHeight));

      let next: Insets;
      if (window.innerWidth < 700) {
        const leftBottom = left?.bottom ?? 148;
        let topInset = leftBottom;
        if (isLineListOpen) {
          topInset = Math.min(leftBottom, Math.round(window.innerHeight * 0.35));
        }
        let bottomInset = 96;
        if (sheetRef.current !== null) {
          // offsetTop ignores the sheet's slide-in animation, so this is where the sheet
          // ends up, not where it is mid-slide.
          bottomInset = Math.max(0, window.innerHeight - sheetRef.current.offsetTop);
        } else if (bottomRect !== undefined) {
          bottomInset = Math.max(0, window.innerHeight - bottomRect.top);
        }
        next = {
          top: Math.ceil(topInset),
          right: 0,
          bottom: Math.ceil(bottomInset),
          left: 0,
        };
      } else {
        let reservedBottom = Math.max(bottomLeftHeight, creditHeight) + 12;
        if (sliderHeight > 0) {
          reservedBottom += sliderHeight + 10;
        }
        next = { top: 0, right: 0, bottom: Math.ceil(reservedBottom), left: 344 };
        if (sheet !== undefined) {
          next.right = Math.ceil(sheet.width + 24);
        }
      }
      setInsets((current) => {
        if (current.top === next.top && current.right === next.right
          && current.bottom === next.bottom && current.left === next.left) {
          return current;
        }
        return next;
      });
    }
    const observer = new ResizeObserver(measurePanels);
    if (leftColumnRef.current !== null) {
      observer.observe(leftColumnRef.current);
    }
    if (sheetRef.current !== null) {
      observer.observe(sheetRef.current);
    }
    const bottomBar = document.querySelector(".map-view__bottom");
    if (bottomBar !== null) {
      observer.observe(bottomBar);
    }
    const bottomLeft = document.querySelector(".map-view__bottom-left");
    if (bottomLeft !== null) {
      observer.observe(bottomLeft);
    }
    const credit = document.querySelector(".map-view__credit");
    if (credit !== null) {
      observer.observe(credit);
    }
    const stopSlider = document.querySelector(".stop-slider");
    if (stopSlider !== null) {
      observer.observe(stopSlider);
    }
    window.addEventListener("resize", measurePanels);
    measurePanels();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measurePanels);
    };
  }, [selectedComplexId, focusedRouteId, focusedLayout, selectedTripId, isLineListOpen]);

  // The camera moves when a station or line is picked, not when a sheet closes, so going
  // back to a line leaves the map where the rider was looking.
  useEffect(() => {
    if (selectedComplexId === null) {
      return;
    }
    const complex = findComplexById(stations, selectedComplexId);
    if (complex !== null) {
      const bounds = coordinateBounds(complex.stations);
      if (bounds !== null) {
        mapRef.current?.flyToBounds(bounds);
      }
    }
  }, [selectedComplexId, stations]);

  useEffect(() => {
    if (focusedRouteId === null || selectedTripIdRef.current !== null) {
      return;
    }
    const bounds = routeBounds(focusedRouteId, lines, stations);
    if (bounds !== null) {
      mapRef.current?.flyToBounds(bounds);
    }
  }, [focusedRouteId, lines, stations]);

  function clearMap() {
    setSelectedComplexId(null);
    setFocusedRouteId(null);
    setHoveredRouteId(null);
    setSelectedTripId(null);
    setSelectedStopId(null);
  }

  const focusLine = useCallback((routeId: string | null) => {
    setSelectedComplexId(null);
    setSelectedTripId(null);
    setSelectedStopId(null);
    setFocusedRouteId(routeId);
    // A tap on a touch screen fires a hover with no matching leave, so clear it here.
    setHoveredRouteId(null);
    if (routeId !== null && window.innerWidth < 700) {
      setIsLineListOpen(false);
    }
  }, []);

  // design.md, Interactions: tapping a train focuses its line and opens its sheet.
  const selectTrain = useCallback((tripId: string) => {
    const train = findTrain(trainsRef.current, tripId);
    if (train === null) {
      return;
    }
    setSelectedComplexId(null);
    setHoveredRouteId(null);
    if (train.routeId !== focusedRouteId) {
      setSelectedStopId(null);
    }
    setFocusedRouteId(train.routeId);
    setSelectedTripId(tripId);
    // Flown here rather than in an effect, so tapping the same train again flies back to it.
    const coordinates = trainCoordinates(train, stationsById, Date.now());
    if (coordinates !== null) {
      mapRef.current?.flyToPoint(coordinates, TRAIN_MINIMUM_ZOOM, TRAIN_FLIGHT_MS);
    }
  }, [focusedRouteId, stationsById]);

  function selectStop(stationId: string) {
    setSelectedStopId(stationId);
    const coordinates = stationCoordinates(stationId, stationsById);
    if (coordinates !== null) {
      mapRef.current?.flyToPoint(coordinates, STOP_MINIMUM_ZOOM, STOP_FLIGHT_MS);
    }
  }

  const lineRows = useMemo(
    () => buildLineRows(routes, lines, stations, trains, trainsLoaded),
    [routes, lines, stations, trains, trainsLoaded],
  );
  const mapStationList = useMemo(
    () => mapStations(stations, junctionComplexIds(lines, stations)),
    [stations, lines],
  );
  const selectedStation = findComplexById(stations, selectedComplexId);

  let isStale = false;
  if (status !== null && statusFetchedAtMs !== null) {
    isStale = computeFeedFreshness(status, statusFetchedAtMs, nowMs).isStale;
  }

  const appStyle = {
    "--bottom-bar-height": `${bottomBarHeight}px`,
    "--phone-credit-height": `${phoneCreditHeight}px`,
  } as CSSProperties;

  const statusCard = (
    <FeedStatusCard
      status={status}
      statusFetchedAtMs={statusFetchedAtMs}
      statusError={statusError}
      nowMs={nowMs}
    />
  );

  let selectedStripRow: number | null = null;
  if (selectedStopId !== null) {
    selectedStripRow = focusedRowOf.get(selectedStopId) ?? null;
  }

  // One sheet at a time on the right: a station board wins, then a picked train, then the line.
  let rightSheet: ReactNode = null;
  if (selectedComplexId !== null) {
    rightSheet = <StationBoard
      complexId={selectedComplexId}
      station={selectedStation}
      isStale={isStale}
      nowMs={nowMs}
      onClose={() => setSelectedComplexId(null)}
    />;
  } else if (focusedRouteId !== null && selectedTripId !== null) {
    rightSheet = <TrainSheet
      routeId={focusedRouteId}
      train={findTrain(trains, selectedTripId)}
      nowMs={nowMs}
      isStale={isStale}
      onBack={() => setSelectedTripId(null)}
      onClose={clearMap}
    />;
  } else if (focusedRouteId !== null && focusedLayout !== null) {
    const lineRow = findLineRow(lineRows, focusedRouteId);
    let endpoints = `Line ${focusedRouteId}`;
    let statusText = "";
    if (lineRow !== null) {
      endpoints = lineRow.endpoints;
      statusText = lineRow.statusText;
    }
    rightSheet = <LineSheet
      routeId={focusedRouteId}
      endpoints={endpoints}
      statusText={statusText}
      layout={focusedLayout}
      rowOf={focusedRowOf}
      stationsById={stationsById}
      trains={trains}
      nowMs={nowMs}
      isStale={isStale}
      selectedRow={selectedStripRow}
      onSelectRow={(row) => selectStop(focusedLayout.rows[row].stationId)}
      onSelectTrain={selectTrain}
      onClose={() => focusLine(null)}
    />;
  }

  let stopSlider: ReactNode = null;
  if (focusedRouteId !== null && focusedSlider !== null) {
    stopSlider = <StopSlider
      routeId={focusedRouteId}
      layout={focusedSlider}
      stationName={(stationId) => stationsById.get(stationId)?.station.name ?? stationId}
      selectedStationId={selectedStopId}
      onSelectStation={selectStop}
    />;
  }

  return (
    <div className="app" style={appStyle}>
      <div
        className="map-slot"
        data-focused-route={focusedRouteId ?? ""}
        data-hovered-route={hoveredRouteId ?? ""}
        aria-label="Subway map"
      >
        <MapView
          ref={mapRef}
          insets={insets}
          statusSlot={statusCard}
          onClear={clearMap}
          onScaleChange={setMapScale}
        >
          {(scale) => <SubwayLayer
            scale={scale}
            trains={trains}
            isStale={isStale}
            lines={lines}
            complexes={stations}
            stations={mapStationList}
            focusedRouteId={focusedRouteId}
            hoveredRouteId={hoveredRouteId}
            onFocusLine={focusLine}
            onHoverLine={setHoveredRouteId}
            onSelectComplex={setSelectedComplexId}
            selectedTripId={selectedTripId}
            onSelectTrain={selectTrain}
            markedStationId={selectedStopId}
          />}
        </MapView>
      </div>

      <div className="left-column" ref={leftColumnRef}>
        <StationSearch
          stations={stations}
          selectedComplexId={selectedComplexId}
          onSelectComplex={setSelectedComplexId}
        />

        <LineList
          rows={lineRows}
          loading={routesLoading}
          error={routesError}
          focusedRouteId={focusedRouteId}
          isOpen={isLineListOpen}
          onToggleOpen={() => setIsLineListOpen((open) => !open)}
          onHoverLine={setHoveredRouteId}
          onFocusLine={focusLine}
        />
      </div>

      {rightSheet !== null && (
        <div className="right-sheet" ref={sheetRef}>{rightSheet}</div>
      )}

      {stopSlider !== null && (
        <div className="stop-slider-slot" style={{ left: insets.left, right: insets.right }}>{stopSlider}</div>
      )}

      <StationButtons
        stations={mapStationList}
        scale={mapScale}
        focusedRouteId={focusedRouteId}
        selectedComplexId={selectedComplexId}
        insets={insets}
        onSelectComplex={setSelectedComplexId}
      />
    </div>
  );
}
