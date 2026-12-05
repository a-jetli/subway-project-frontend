import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  ApiHttpError,
  fetchLines,
  fetchRoutes,
  fetchStations,
  fetchStatus,
  fetchTracks,
  fetchTrains,
  fetchTrips,
} from "./api/client.ts";
import type { Complex, Journey, Line, Place, Route, Status, Track, Train, TripPlan, TripPoint } from "./api/types.ts";
import { PHONE_MAX_WIDTH } from "./config.ts";
import { curveLookup } from "./map/trackCurves.ts";
import { mapSizes } from "./map/mapSizes.ts";
import { FeedStatusCard } from "./panels/FeedStatusCard.tsx";
import { LineList } from "./panels/LineList.tsx";
import { LineSheet } from "./panels/LineSheet.tsx";
import type { StationInfo } from "./panels/LineSheet.tsx";
import { StationBoard } from "./panels/StationBoard.tsx";
import { StationSearch } from "./panels/StationSearch.tsx";
import type { RouteEndName, RouteEnds } from "./panels/StationSearch.tsx";
import { StopSlider } from "./panels/StopSlider.tsx";
import { TrainSheet } from "./panels/TrainSheet.tsx";
import { TripSummary } from "./panels/TripSummary.tsx";
import type { TripSummaryStatus } from "./panels/TripSummary.tsx";
import { tripEndpoint, tripEndName, tripErrorMessage } from "./trips/tripPlanning.ts";
import type { TripEndChoice } from "./trips/tripPlanning.ts";
import { fastestJourney, segmentPoints, tripSegments } from "./trips/tripRoute.ts";
import { buildLineRows, buildStationNameMap } from "./panels/lineSummary.ts";
import type { LineRowSummary } from "./panels/lineSummary.ts";
import { stripLayout, stripRowsByStation } from "./panels/lineStrip.ts";
import type { StripLayout } from "./panels/lineStrip.ts";
import { sliderLayout } from "./panels/sliderLayout.ts";
import type { SliderLayout } from "./panels/sliderLayout.ts";
import { estimateProgress, stationIdForStop } from "./trains/positionEstimate.ts";
import { POLL_INTERVAL_MS, computeFeedFreshness, trainsAreStale } from "./time.ts";
import { buildStationGroups, findStationGroup, resolveStationGroupId } from "./stationGroups.ts";
import type { StationGroup } from "./stationGroups.ts";
import { MapView } from "./map/MapView.tsx";
import type { MapViewHandle } from "./map/MapView.tsx";
import type { Insets } from "./map/camera.ts";
import { StationButtons } from "./map/StationButtons.tsx";
import { SubwayLayer } from "./map/SubwayLayer.tsx";
import { TripLayer } from "./map/TripLayer.tsx";
import { PlaceTag } from "./map/PlaceTag.tsx";
import { colorFamilies } from "./map/families.ts";
import { coordinateBounds, routeBounds } from "./map/subwayData.ts";
import { junctionComplexIds, mapStations } from "./map/stationLabels.ts";
import type { Coordinates } from "./map/webMercator.ts";
import { distinctRouteIds } from "./panels/stationSearch.ts";
import "./App.css";

// Camera moves for the stop slider (design.md, Interactions) and a tapped train. Each keeps
// the current zoom unless it is further out than these camera scales.
const STOP_FLIGHT_MS = 420;
const TRAIN_FLIGHT_MS = 620;
const STOP_MINIMUM_ZOOM = 0.15;
const TRAIN_MINIMUM_ZOOM = 0.3;

type TripState =
  | { kind: "none" }
  // A place picked in the search box, with its card and Route button showing. A found station
  // needs no state of its own: it is whichever station's board is open (see foundEnd).
  | { kind: "placeFound"; place: Place }
  // Route form open with at least one end still empty.
  | { kind: "choosing"; start: TripEndChoice | null; destination: TripEndChoice | null }
  | { kind: "planning"; start: TripEndChoice; destination: TripEndChoice }
  | { kind: "shown"; start: TripEndChoice; destination: TripEndChoice; plan: TripPlan; journey: Journey }
  | { kind: "failed"; start: TripEndChoice; destination: TripEndChoice; message: string };

function summaryStatus(trip: TripState): TripSummaryStatus | null {
  if (trip.kind === "planning") {
    return { kind: "loading" };
  }
  if (trip.kind === "shown") {
    return { kind: "shown", journey: trip.journey, closuresAvoided: trip.plan.closuresAvoided };
  }
  if (trip.kind === "failed") {
    return { kind: "failed", message: trip.message };
  }
  return null;
}

function routeEnds(trip: TripState): RouteEnds | null {
  if (trip.kind === "none" || trip.kind === "placeFound") {
    return null;
  }
  return { start: trip.start, destination: trip.destination };
}

type MapPin = { name: string; latitude: number; longitude: number };

function endPin(end: TripEndChoice, groups: StationGroup[]): MapPin | null {
  if (end.kind === "place") {
    return end.place;
  }
  const group = findStationGroup(groups, end.groupId);
  if (group === null) {
    return null;
  }
  return group;
}

// Pink pins: a found place, a route's destination (station or place), and a start that is a place.
// A found station needs no pin, since its board is open and its dot is marked.
function tripPins(trip: TripState, groups: StationGroup[]): MapPin[] {
  const pins: MapPin[] = [];
  if (trip.kind === "placeFound") {
    pins.push(trip.place);
    return pins;
  }
  const route = routeEnds(trip);
  if (route === null) {
    return pins;
  }
  if (route.destination !== null) {
    const destinationPin = endPin(route.destination, groups);
    if (destinationPin !== null) {
      pins.push(destinationPin);
    }
  }
  if (route.start !== null && route.start.kind === "place") {
    pins.push(route.start.place);
  }
  return pins;
}

function tripPointKey(point: TripPoint): string {
  if (point.stationId !== null) {
    return point.stationId;
  }
  return `${point.latitude},${point.longitude}`;
}

function journeyKey(journey: Journey): string {
  const parts: string[] = [journey.departure, journey.arrival];
  for (const leg of journey.legs) {
    const routeId = leg.routeId ?? "";
    const tripId = leg.tripId ?? "";
    const fromKey = tripPointKey(leg.from);
    const toKey = tripPointKey(leg.to);
    parts.push(`${leg.type}:${routeId}:${tripId}:${fromKey}:${toKey}:${leg.departure}:${leg.arrival}`);
  }
  return parts.join("|");
}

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

function writeStationToUrl(groupId: string | null): void {
  const url = new URL(window.location.href);
  if (groupId === null) {
    url.searchParams.delete("station");
  } else {
    url.searchParams.set("station", groupId);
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

// True on a phone-width screen, kept current as the window resizes.
function useIsPhone(): boolean {
  const [isPhone, setIsPhone] = useState<boolean>(() => window.innerWidth < PHONE_MAX_WIDTH);
  useEffect(() => {
    function update() {
      setIsPhone(window.innerWidth < PHONE_MAX_WIDTH);
    }
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return isPhone;
}

export default function App() {
  const mapRef = useRef<MapViewHandle>(null);
  const leftColumnRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState<Insets>(() => {
    if (window.innerWidth < PHONE_MAX_WIDTH) {
      return { top: 148, right: 0, bottom: 96, left: 0 };
    }
    return { top: 0, right: 0, bottom: 64, left: 344 };
  });
  const [bottomBarHeight, setBottomBarHeight] = useState<number>(52);
  const [creditHeight, setCreditHeight] = useState<number>(28);
  const [focusedRouteId, setFocusedRouteId] = useState<string | null>(null);
  const [hoveredRouteId, setHoveredRouteId] = useState<string | null>(null);
  const [mapScale, setMapScale] = useState<number | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
    readInitialStationFromUrl,
  );
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  // A focused line shows as the line sheet on desktop and as the stop slider on phone, never both.
  const isPhone = useIsPhone();
  const [trip, setTrip] = useState<TripState>({ kind: "none" });
  const tripRequestCounterRef = useRef(0);
  // The focused line's stop that the stop slider points at, ringed on the map.
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);

  const [routes, setRoutes] = useState<Route[]>([]);
  const [routesLoading, setRoutesLoading] = useState<boolean>(true);
  const [routesError, setRoutesError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [stations, setStations] = useState<Complex[]>([]);
  const [stationsLoaded, setStationsLoaded] = useState<boolean>(false);
  const [stationsError, setStationsError] = useState<boolean>(false);

  const [trains, setTrains] = useState<Train[]>([]);
  const [trainsFetchedAtMs, setTrainsFetchedAtMs] = useState<number | null>(null);

  const [status, setStatus] = useState<Status | null>(null);
  const [statusFetchedAtMs, setStatusFetchedAtMs] = useState<number | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [pageOpenedAtMs] = useState<number>(() => Date.now());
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
          "Couldn't load the subway lines. Try reloading the page.",
        );
        setRoutesLoading(false);
      });

    fetchStations()
      .then((loadedStations) => {
        if (!cancelled) {
          setStations(loadedStations);
          setStationsLoaded(true);
          setStationsError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStationsLoaded(true);
          setStationsError(true);
        }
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

    fetchTracks()
      .then((loadedTracks) => {
        if (!cancelled) {
          setTracks(loadedTracks);
        }
      })
      .catch(() => {
        // Without curves the lines run straight between stations, as they did before /api/tracks.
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
          setTrainsFetchedAtMs(Date.now());
        })
        .catch(() => {
          // Keep the last trains; trainsAreStale marks them stale if polls keep failing.
        });
    }

    pollLiveFeeds();
    const timerId = window.setInterval(pollLiveFeeds, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, []);

  const stationGroups = useMemo(() => buildStationGroups(stations), [stations]);
  const resolvedGroupId = resolveStationGroupId(selectedGroupId, stationGroups);
  const selectedGroup = findStationGroup(stationGroups, resolvedGroupId);

  // Old links may carry a grouped member's complexId (such as ?station=318); upgrade to its groupId.
  useEffect(() => {
    if (selectedGroupId === null || stationGroups.length === 0) {
      return;
    }
    const resolved = resolveStationGroupId(selectedGroupId, stationGroups);
    if (resolved !== null && resolved !== selectedGroupId) {
      setSelectedGroupId(resolved);
    }
  }, [selectedGroupId, stationGroups]);

  useEffect(() => {
    writeStationToUrl(selectedGroupId);
  }, [selectedGroupId]);

  const stationsById = useMemo(() => buildStationsById(stations), [stations]);
  const tripStationCoordinates = useMemo(() => {
    const coordinates = new Map<string, Coordinates>();
    for (const [stationId, info] of stationsById) {
      coordinates.set(stationId, { latitude: info.station.latitude, longitude: info.station.longitude });
    }
    return coordinates;
  }, [stationsById]);
  const tripCurves = useMemo(() => curveLookup(tracks), [tracks]);
  const tripLaneGap = mapScale === null ? 0 : mapSizes(mapScale).laneGap / mapScale;
  const tripKey = useMemo(() => {
    if (trip.kind !== "shown") {
      return "";
    }
    return journeyKey(trip.journey);
  }, [trip]);
  const segments = useMemo(() => {
    if (trip.kind !== "shown") {
      return [];
    }
    return tripSegments(trip.journey, tripStationCoordinates, tripCurves, tripLaneGap);
  }, [trip, tripStationCoordinates, tripCurves, tripLaneGap]);
  const tripBounds = useMemo(() => {
    if (trip.kind !== "shown") {
      return null;
    }
    return coordinateBounds(segmentPoints(tripSegments(trip.journey, tripStationCoordinates, tripCurves)));
  }, [trip, tripStationCoordinates, tripCurves]);

  useEffect(() => {
    if (tripBounds !== null) {
      mapRef.current?.flyToBounds(tripBounds);
    }
  }, [tripBounds]);

  useEffect(() => {
    return () => {
      tripRequestCounterRef.current += 1;
    };
  }, []);
  const stationNames = useMemo(() => buildStationNameMap(stations), [stations]);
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
      const bottomRect = bottomBar?.getBoundingClientRect();
      const bottomLeftHeight = bottomLeft?.getBoundingClientRect().height ?? 52;
      const bottomTotalHeight = bottomRect?.height ?? bottomLeftHeight;
      const measuredCreditHeight = credit?.getBoundingClientRect().height ?? 28;

      setBottomBarHeight(Math.ceil(Math.max(bottomLeftHeight, bottomTotalHeight)));
      setCreditHeight(Math.ceil(measuredCreditHeight));

      let next: Insets;
      if (window.innerWidth < PHONE_MAX_WIDTH) {
        const leftBottom = left?.bottom ?? 148;
        const topInset = leftBottom;
        let bottomInset = 96;
        if (sheetRef.current !== null) {
          // offsetTop ignores the sheet's slide-in animation, so this is where the sheet
          // ends up, not where it is mid-slide.
          bottomInset = Math.max(0, window.innerHeight - sheetRef.current.offsetTop);
        } else if (stopSlider !== null) {
          bottomInset = Math.max(0, window.innerHeight - stopSlider.getBoundingClientRect().top);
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
        const reservedBottom = Math.max(bottomLeftHeight, measuredCreditHeight) + 12;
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
  }, [selectedGroupId, focusedRouteId, focusedLayout, focusedSlider, selectedTripId, isPhone]);

  // The camera moves when a station or line is picked, not when a sheet closes, so going
  // back to a line leaves the map where the rider was looking.
  useEffect(() => {
    if (selectedGroup === null) {
      return;
    }
    const groupStations: Coordinates[] = [];
    for (const complex of selectedGroup.complexes) {
      for (const station of complex.stations) {
        groupStations.push(station);
      }
    }
    const bounds = coordinateBounds(groupStations);
    if (bounds !== null) {
      mapRef.current?.flyToBounds(bounds);
    }
  }, [selectedGroup]);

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
    setSelectedGroupId(null);
    setFocusedRouteId(null);
    setHoveredRouteId(null);
    setSelectedTripId(null);
    setSelectedStopId(null);
  }

  function clearTrip() {
    tripRequestCounterRef.current += 1;
    setTrip({ kind: "none" });
    setSelectedGroupId(null);
  }

  async function planTrip(start: TripEndChoice, destination: TripEndChoice) {
    const requestNumber = ++tripRequestCounterRef.current;
    clearMap();
    setTrip({ kind: "planning", start, destination });
    try {
      const plan = await fetchTrips(tripEndpoint(start), tripEndpoint(destination), null);
      if (requestNumber !== tripRequestCounterRef.current) {
        return;
      }
      const journey = fastestJourney(plan);
      if (journey === null) {
        setTrip({ kind: "failed", start, destination, message: "No subway route found in the next 24 hours." });
        return;
      }
      setTrip({ kind: "shown", start, destination, plan, journey });
    } catch (error) {
      if (requestNumber !== tripRequestCounterRef.current) {
        return;
      }
      const serverMessage = error instanceof ApiHttpError ? error.serverMessage : null;
      setTrip({ kind: "failed", start, destination, message: tripErrorMessage(serverMessage) });
    }
  }

  // A tap on empty map also drops a found place, but never a route the rider set up.
  function clearMapTap() {
    clearMap();
    if (trip.kind === "placeFound") {
      setTrip({ kind: "none" });
    }
  }

  // Search, a map tap, and a station button all land here. The station becomes the found one
  // (its card and Route button show in the search panel) unless a route is already set up.
  const selectStation = useCallback((groupId: string) => {
    setTrip((current) => {
      if (current.kind === "placeFound") {
        return { kind: "none" };
      }
      return current;
    });
    setSelectedGroupId(groupId);
  }, []);

  function pickPlace(place: Place) {
    tripRequestCounterRef.current += 1;
    clearMap();
    setTrip({ kind: "placeFound", place });
    mapRef.current?.flyToPoint(place, TRAIN_MINIMUM_ZOOM, TRAIN_FLIGHT_MS);
  }

  function startRoute() {
    if (foundEnd === null) {
      return;
    }
    clearMap();
    setTrip({ kind: "choosing", start: null, destination: foundEnd });
  }

  // Fills one end of the route; once both ends are known, plans the trip.
  function pickRouteEnd(which: RouteEndName, end: TripEndChoice) {
    const route = routeEnds(trip);
    if (route === null) {
      return;
    }
    let start = route.start;
    let destination = route.destination;
    if (which === "start") {
      start = end;
    } else {
      destination = end;
    }
    if (start === null || destination === null) {
      tripRequestCounterRef.current += 1;
      setTrip({ kind: "choosing", start, destination });
      return;
    }
    void planTrip(start, destination);
  }

  function planTripAgain() {
    if (trip.kind !== "shown") {
      return;
    }
    void planTrip(trip.start, trip.destination);
  }

  function clearRouteEnd(which: RouteEndName) {
    const route = routeEnds(trip);
    if (route === null) {
      return;
    }
    let start = route.start;
    let destination = route.destination;
    if (which === "start") {
      start = null;
    } else {
      destination = null;
    }
    tripRequestCounterRef.current += 1;
    setTrip({ kind: "choosing", start, destination });
  }

  function pickRouteStation(which: RouteEndName, groupId: string) {
    const group = findStationGroup(stationGroups, groupId);
    if (group !== null) {
      pickRouteEnd(which, { kind: "station", groupId: group.groupId, name: group.name });
    }
  }

  function pickRoutePlace(which: RouteEndName, place: Place) {
    pickRouteEnd(which, { kind: "place", place });
  }

  // Closing the route goes back to the destination's card, as if Route was never pressed.
  function closeRoute() {
    const route = routeEnds(trip);
    tripRequestCounterRef.current += 1;
    if (route === null || route.destination === null) {
      setTrip({ kind: "none" });
      return;
    }
    if (route.destination.kind === "place") {
      setTrip({ kind: "placeFound", place: route.destination.place });
      return;
    }
    setTrip({ kind: "none" });
    setSelectedGroupId(route.destination.groupId);
  }

  const focusLine = useCallback((routeId: string | null) => {
    setSelectedGroupId(null);
    setSelectedTripId(null);
    setSelectedStopId(null);
    setFocusedRouteId(routeId);
    // A tap on a touch screen fires a hover with no matching leave, so clear it here.
    setHoveredRouteId(null);
  }, []);

  // design.md, Interactions: tapping a train focuses its line and opens its sheet.
  const selectTrain = useCallback((tripId: string) => {
    const train = findTrain(trainsRef.current, tripId);
    if (train === null) {
      return;
    }
    setSelectedGroupId(null);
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

  // Keeping selectStop and selectStripRow stable per stationsById or layout lets the
  // memo-wrapped StripRows inside LineStrip skip the 1-second clock re-render.
  const selectStop = useCallback((stationId: string) => {
    setSelectedStopId(stationId);
    const coordinates = stationCoordinates(stationId, stationsById);
    if (coordinates !== null) {
      mapRef.current?.flyToPoint(coordinates, STOP_MINIMUM_ZOOM, STOP_FLIGHT_MS);
    }
  }, [stationsById]);

  const selectStripRow = useCallback((row: number) => {
    if (focusedLayout === null) {
      return;
    }
    selectStop(focusedLayout.rows[row].stationId);
  }, [focusedLayout, selectStop]);

  const stationName = useCallback((stationId: string) => {
    return stationsById.get(stationId)?.station.name ?? stationId;
  }, [stationsById]);

  const transfersAt = useCallback((stationId: string) => {
    const info = stationsById.get(stationId);
    if (info === undefined || focusedRouteId === null) {
      return [];
    }
    const others: string[] = [];
    for (const routeId of distinctRouteIds(info.complex.routeIds)) {
      if (routeId !== focusedRouteId) {
        others.push(routeId);
      }
    }
    return others;
  }, [stationsById, focusedRouteId]);

  const trainsLoaded = trainsFetchedAtMs !== null;
  const lineRows = useMemo(
    () => buildLineRows(routes, lines, stations, trains, trainsLoaded),
    [routes, lines, stations, trains, trainsLoaded],
  );
  const families = useMemo(() => colorFamilies(lines), [lines]);
  const mapStationList = useMemo(
    () => mapStations(stations, junctionComplexIds(families, stations)),
    [stations, families],
  );
  // What the search panel's card shows, with its Route button: the found place, else the station
  // whose board is open. Memoized so the card's effects see a new value only on a real change.
  const foundEnd = useMemo<TripEndChoice | null>(() => {
    if (trip.kind === "placeFound") {
      return { kind: "place", place: trip.place };
    }
    if (trip.kind !== "none" || selectedGroup === null) {
      return null;
    }
    return { kind: "station", groupId: selectedGroup.groupId, name: selectedGroup.name };
  }, [trip, selectedGroup]);

  const trainsStale = trainsAreStale(trainsFetchedAtMs, pageOpenedAtMs, nowMs);
  let isStale = trainsStale;
  if (status !== null && statusFetchedAtMs !== null && computeFeedFreshness(status, statusFetchedAtMs, nowMs).isStale) {
    isStale = true;
  }

  const appStyle = {
    "--bottom-bar-height": `${bottomBarHeight}px`,
    "--credit-height": `${creditHeight}px`,
  } as CSSProperties;

  const statusCard = (
    <FeedStatusCard
      status={status}
      statusFetchedAtMs={statusFetchedAtMs}
      statusError={statusError}
      trainsFetchedAtMs={trainsFetchedAtMs}
      trainsStale={trainsStale}
      nowMs={nowMs}
    />
  );

  let selectedStripRow: number | null = null;
  if (selectedStopId !== null) {
    selectedStripRow = focusedRowOf.get(selectedStopId) ?? null;
  }

  // One sheet at a time on the right: a station board wins, then a picked train, then the line.
  let rightSheet: ReactNode = null;
  if (selectedGroupId !== null) {
    rightSheet = <StationBoard
      groupId={resolvedGroupId ?? selectedGroupId}
      group={selectedGroup}
      stationsLoaded={stationsLoaded}
      stationsError={stationsError}
      lines={lines}
      stationNames={stationNames}
      isStale={isStale}
      nowMs={nowMs}
      onClose={() => setSelectedGroupId(null)}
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
  } else if (focusedRouteId !== null && focusedLayout !== null && !isPhone) {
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
      onSelectRow={selectStripRow}
      onSelectTrain={selectTrain}
      onClose={() => focusLine(null)}
    />;
  }

  // Phone only, and only while no board or train sheet holds the bottom of the screen.
  let stopSlider: ReactNode = null;
  if (isPhone && rightSheet === null && focusedRouteId !== null && focusedSlider !== null) {
    stopSlider = <StopSlider
      routeId={focusedRouteId}
      layout={focusedSlider}
      stationName={stationName}
      transfersAt={transfersAt}
      trains={trains}
      nowMs={nowMs}
      selectedStationId={selectedStopId}
      onSelectStation={selectStop}
      onSelectTrain={selectTrain}
    />;
  }

  const pins = tripPins(trip, stationGroups);
  const route = routeEnds(trip);

  // While a trip is planned, its steps take the Lines list's place in the left column.
  let leftColumnBody: ReactNode = <LineList
    rows={lineRows}
    loading={routesLoading}
    error={routesError}
    focusedRouteId={focusedRouteId}
    onHoverLine={setHoveredRouteId}
    onFocusLine={focusLine}
  />;
  const tripStatus = summaryStatus(trip);
  if (tripStatus !== null && route !== null && route.start !== null && route.destination !== null) {
    leftColumnBody = <TripSummary
      status={tripStatus}
      startName={tripEndName(route.start)}
      destinationName={tripEndName(route.destination)}
      nowMs={nowMs}
      onPlanAgain={planTripAgain}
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
          onClear={clearMapTap}
          onScaleChange={setMapScale}
        >
          {(scale) => <>
            <SubwayLayer
              scale={scale}
              trains={trains}
              isStale={isStale}
              families={families}
              tracks={tracks}
              stations={mapStationList}
              focusedRouteId={focusedRouteId}
              hoveredRouteId={hoveredRouteId}
              onFocusLine={focusLine}
              onHoverLine={setHoveredRouteId}
              onSelectGroup={selectStation}
              selectedTripId={selectedTripId}
              onSelectTrain={selectTrain}
              markedStationId={selectedStopId}
              dimmed={trip.kind === "shown"}
            />
            {trip.kind === "shown" && <TripLayer routeKey={tripKey} segments={segments} scale={scale} />}
            {pins.map((pin, index) => <PlaceTag
              key={index}
              name={pin.name}
              latitude={pin.latitude}
              longitude={pin.longitude}
              scale={scale}
            />)}
          </>}
        </MapView>
      </div>

      <div className="left-column" ref={leftColumnRef}>
        <div className="left-rail">
          <StationSearch
            groups={stationGroups}
            found={foundEnd}
            route={route}
            onSelectGroup={selectStation}
            onPickPlace={pickPlace}
            onClear={clearTrip}
            onStartRoute={startRoute}
            onPickRouteStation={pickRouteStation}
            onPickRoutePlace={pickRoutePlace}
            onClearRouteEnd={clearRouteEnd}
            onCloseRoute={closeRoute}
          />

          {leftColumnBody}
        </div>
      </div>

      {rightSheet !== null && (
        <div className="right-sheet" ref={sheetRef}>{rightSheet}</div>
      )}

      {stopSlider !== null && (
        <div className="stop-slider-slot">{stopSlider}</div>
      )}

      <StationButtons
        stations={mapStationList}
        scale={mapScale}
        focusedRouteId={focusedRouteId}
        selectedGroupId={resolvedGroupId ?? selectedGroupId}
        insets={insets}
        onSelectGroup={selectStation}
      />
    </div>
  );
}
