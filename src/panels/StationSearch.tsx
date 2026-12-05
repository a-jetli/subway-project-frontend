import { useEffect, useMemo, useState } from "react";
import type { Place } from "../api/types.ts";
import { findStationGroup } from "../stationGroups.ts";
import type { StationGroup } from "../stationGroups.ts";
import type { TripEndChoice } from "../trips/tripPlanning.ts";
import { tripEndName } from "../trips/tripPlanning.ts";
import { SearchField } from "./SearchField.tsx";
import { LineMarks } from "./LineMark.tsx";
import { buildStationOptions, distinctRouteIds, shortPlaceAddress } from "./stationSearch.ts";
import type { StationSearchOption } from "./stationSearch.ts";
import "./StationSearch.css";

export type RouteEndName = "start" | "destination";

// A route being set up or shown: either end is null until the rider picks it.
export type RouteEnds = { start: TripEndChoice | null; destination: TripEndChoice | null };

type StationSearchProps = {
  groups: StationGroup[];
  found: TripEndChoice | null;
  route: RouteEnds | null;
  onSelectGroup: (groupId: string) => void;
  onPickPlace: (place: Place) => void;
  onClear: () => void;
  onStartRoute: () => void;
  onPickRouteStation: (which: RouteEndName, groupId: string) => void;
  onPickRoutePlace: (which: RouteEndName, place: Place) => void;
  onClearRouteEnd: (which: RouteEndName) => void;
  onCloseRoute: () => void;
};

// The top-left panel. It grows with what the rider is doing: a search box, then a card for a
// found place, then two boxes (from, to) while planning a route there.
export function StationSearch({
  groups,
  found,
  route,
  onSelectGroup,
  onPickPlace,
  onClear,
  onStartRoute,
  onPickRouteStation,
  onPickRoutePlace,
  onClearRouteEnd,
  onCloseRoute,
}: StationSearchProps) {
  const options = useMemo(() => buildStationOptions(groups), [groups]);

  let body = <MainSearch
    options={options}
    groups={groups}
    found={found}
    onSelectGroup={onSelectGroup}
    onPickPlace={onPickPlace}
    onClear={onClear}
    onStartRoute={onStartRoute}
  />;
  if (route !== null) {
    body = <RouteForm
      options={options}
      route={route}
      onPickRouteStation={onPickRouteStation}
      onPickRoutePlace={onPickRoutePlace}
      onClearRouteEnd={onClearRouteEnd}
      onCloseRoute={onCloseRoute}
    />;
  }

  return (
    <header className="station-search">
      <h1 className="station-search__title">NYC subway map</h1>
      {body}
    </header>
  );
}

type MainSearchProps = {
  options: StationSearchOption[];
  groups: StationGroup[];
  found: TripEndChoice | null;
  onSelectGroup: (groupId: string) => void;
  onPickPlace: (place: Place) => void;
  onClear: () => void;
  onStartRoute: () => void;
};

function MainSearch({
  options,
  groups,
  found,
  onSelectGroup,
  onPickPlace,
  onClear,
  onStartRoute,
}: MainSearchProps) {
  const [query, setQuery] = useState(() => endText(found));
  const [isEditing, setIsEditing] = useState(false);

  // The box follows what is found, however it was found: a station tapped on the map fills it in,
  // and closing its board or a tap on empty map empties it. Each new find shows its card again.
  useEffect(() => {
    setQuery(endText(found));
    setIsEditing(false);
  }, [found]);

  function changeQuery(nextQuery: string) {
    setQuery(nextQuery);
    setIsEditing(true);
  }

  function pickStation(groupId: string) {
    setIsEditing(false);
    onSelectGroup(groupId);
  }

  function pickPlace(place: Place) {
    setIsEditing(false);
    onPickPlace(place);
  }

  function clearAll() {
    setQuery("");
    onClear();
  }

  // The card belongs to the text that found it; editing the text hides it until the next pick.
  const showCard = found !== null && !isEditing;

  return (
    <>
      <SearchField
        options={options}
        placeholder="Search stations or places"
        query={query}
        autoFocus={false}
        goLabel={null}
        onQueryChange={changeQuery}
        onPickStation={pickStation}
        onPickPlace={pickPlace}
        onClear={onClear}
        onEscape={clearAll}
      />
      {showCard && found !== null && <FoundCard found={found} groups={groups} onStartRoute={onStartRoute} />}
    </>
  );
}

type FoundCardProps = {
  found: TripEndChoice;
  groups: StationGroup[];
  onStartRoute: () => void;
};

// What the search found, with a Route button: a place shows its short address, a station its lines.
function FoundCard({ found, groups, onStartRoute }: FoundCardProps) {
  const name = tripEndName(found);
  let detail = null;
  if (found.kind === "place") {
    const address = shortPlaceAddress(found.place);
    if (address.length > 0) {
      detail = <p className="place-card__address">{address}</p>;
    }
  } else {
    detail = <StationLines routeIds={groupRouteIds(groups, found.groupId)} />;
  }
  return (
    <section className="place-card" aria-label={name}>
      <h2 className="place-card__name">{name}</h2>
      {detail}
      <button type="button" className="place-card__route" onClick={onStartRoute}>
        <RouteIcon />
        Route
      </button>
    </section>
  );
}

type StationLinesProps = { routeIds: string[] };

function StationLines({ routeIds }: StationLinesProps) {
  return (
    <p className="place-card__lines">
      <LineMarks routeIds={distinctRouteIds(routeIds)} />
    </p>
  );
}

function groupRouteIds(groups: StationGroup[], groupId: string): string[] {
  const group = findStationGroup(groups, groupId);
  if (group === null) {
    return [];
  }
  return group.routeIds;
}

function RouteIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4 14V8.5C4 7.1 5.1 6 6.5 6H12M9.5 3.5L12 6L9.5 8.5" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

type RouteFormProps = {
  options: StationSearchOption[];
  route: RouteEnds;
  onPickRouteStation: (which: RouteEndName, groupId: string) => void;
  onPickRoutePlace: (which: RouteEndName, place: Place) => void;
  onClearRouteEnd: (which: RouteEndName) => void;
  onCloseRoute: () => void;
};

// Two stacked ends joined by a dotted line, like the route they make: the start on top, the
// destination under it. Either can be typed; the start gets the focus while empty.
function RouteForm({
  options,
  route,
  onPickRouteStation,
  onPickRoutePlace,
  onClearRouteEnd,
  onCloseRoute,
}: RouteFormProps) {

  return (
    <div className="route-form">
      <div className="route-form__rail" aria-hidden="true">
        <span className="route-form__start-mark" />
        <span className="route-form__dots" />
        <svg className="route-form__pin" width="14" height="18" viewBox="-9 -27 18 27">
          <path d="M 0 0 C -3 -5 -9 -11 -9 -17 A 9 9 0 1 1 9 -17 C 9 -11 3 -5 0 0 Z" />
        </svg>
      </div>
      <div className="route-form__ends">
        <EndField
          options={options}
          placeholder="From (station or place)"
          end={route.start}
          autoFocus={route.start === null}
          onPickStation={(groupId) => onPickRouteStation("start", groupId)}
          onPickPlace={(place) => onPickRoutePlace("start", place)}
          onClear={() => onClearRouteEnd("start")}
          onEscape={onCloseRoute}
        />
        <EndField
          options={options}
          placeholder="To (station or place)"
          end={route.destination}
          autoFocus={false}
          onPickStation={(groupId) => onPickRouteStation("destination", groupId)}
          onPickPlace={(place) => onPickRoutePlace("destination", place)}
          onClear={() => onClearRouteEnd("destination")}
          onEscape={onCloseRoute}
        />
      </div>
      <button type="button" className="route-form__close" aria-label="Close route" onClick={onCloseRoute}>
        ×
      </button>
    </div>
  );
}

type EndFieldProps = {
  options: StationSearchOption[];
  placeholder: string;
  end: TripEndChoice | null;
  autoFocus: boolean;
  onPickStation: (groupId: string) => void;
  onPickPlace: (place: Place) => void;
  onClear: () => void;
  onEscape: () => void;
};

// One end of the route. The pink arrow shows while there is something to submit: the end is
// still empty, or the rider has typed over it.
function EndField({ options, placeholder, end, autoFocus, onPickStation, onPickPlace, onClear, onEscape }: EndFieldProps) {
  const [query, setQuery] = useState(() => endText(end));
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    setIsEditing(false);
  }, [end]);

  function changeQuery(nextQuery: string) {
    setQuery(nextQuery);
    setIsEditing(true);
  }

  let goLabel: string | null = null;
  if (end === null || isEditing) {
    goLabel = "Plan route";
  }

  return (
    <SearchField
      options={options}
      placeholder={placeholder}
      query={query}
      autoFocus={autoFocus}
      goLabel={goLabel}
      onQueryChange={changeQuery}
      onPickStation={onPickStation}
      onPickPlace={onPickPlace}
      onClear={onClear}
      onEscape={onEscape}
    />
  );
}

function endText(end: TripEndChoice | null): string {
  if (end === null) {
    return "";
  }
  return tripEndName(end);
}
