import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, KeyboardEvent } from "react";
import { ApiHttpError, fetchPlaces } from "../api/client.ts";
import type { Place } from "../api/types.ts";
import { matchStationOption, shortPlaceAddress, submitSearchQuery } from "./stationSearch.ts";
import type { StationSearchOption } from "./stationSearch.ts";
import "./SearchField.css";

type SearchFieldProps = {
  options: StationSearchOption[];
  placeholder: string;
  query: string;
  autoFocus: boolean;
  // Adds a pink button inside the box that does what Enter does.
  goLabel: string | null;
  onQueryChange: (query: string) => void;
  onPickStation: (groupId: string) => void;
  onPickPlace: (place: Place) => void;
  onClear: () => void;
  onEscape: () => void;
};

// One search box: station names autofill from a datalist while typing, and Enter on any other text
// asks /api/places once and lists what it found under the box.
export function SearchField({
  options,
  placeholder,
  query,
  autoFocus,
  goLabel,
  onQueryChange,
  onPickStation,
  onPickPlace,
  onClear,
  onEscape,
}: SearchFieldProps) {
  const [places, setPlaces] = useState<Place[]>([]);
  const [status, setStatus] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const requestCounterRef = useRef(0);
  const datalistId = useId();
  // Memoized so App's 1-second clock doesn't reconcile ~400 station <option> nodes every tick.
  const datalist = useMemo(
    () => (
      <datalist id={datalistId}>
        {options.map((option) => (
          <option key={option.groupId} value={option.label} />
        ))}
      </datalist>
    ),
    [datalistId, options],
  );

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
    return () => {
      requestCounterRef.current += 1;
    };
  }, [autoFocus]);

  function resetPlaceSearch() {
    requestCounterRef.current += 1;
    setPlaces([]);
    setStatus("");
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;
    resetPlaceSearch();
    onQueryChange(nextValue);
    const exactMatch = matchStationOption(nextValue, options);
    if (exactMatch !== null) {
      onPickStation(exactMatch.groupId);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetPlaceSearch();
    const submission = submitSearchQuery(query, options);
    if (submission.kind === "nothing") {
      inputRef.current?.focus();
      return;
    }
    if (submission.kind === "station") {
      onQueryChange(submission.label);
      onPickStation(submission.groupId);
      return;
    }
    await searchPlaces(submission.text);
  }

  async function searchPlaces(text: string) {
    const requestNumber = requestCounterRef.current;
    setStatus("Searching places");
    try {
      const response = await fetchPlaces(text);
      if (requestNumber !== requestCounterRef.current) {
        return;
      }
      const results = response.places.slice(0, 5);
      setPlaces(results);
      setStatus(placeCountMessage(results.length, text));
    } catch (error) {
      if (requestNumber !== requestCounterRef.current) {
        return;
      }
      if (error instanceof ApiHttpError && error.serverMessage !== null) {
        setStatus(error.serverMessage);
      } else {
        setStatus("Place search isn't working right now.");
      }
    }
  }

  function pickPlace(place: Place) {
    resetPlaceSearch();
    onQueryChange(place.name);
    onPickPlace(place);
  }

  function clear() {
    resetPlaceSearch();
    onQueryChange("");
    onClear();
    inputRef.current?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      resetPlaceSearch();
      onEscape();
    }
  }

  let formClassName = "search-field__form";
  if (goLabel !== null) {
    formClassName = `${formClassName} search-field__form--with-go`;
  }
  const showClear = query.length > 0 || places.length > 0;

  return (
    <div className="search-field" onKeyDown={handleKeyDown}>
      <form className={formClassName} onSubmit={handleSubmit} role="search">
        <input
          ref={inputRef}
          type="search"
          className="search-field__input"
          list={datalistId}
          placeholder={placeholder}
          aria-label={placeholder}
          value={query}
          onChange={handleChange}
          autoComplete="off"
        />
        {showClear && (
          <button type="button" className="search-field__clear" aria-label="Clear search" onClick={clear}>
            ×
          </button>
        )}
        {goLabel !== null && <GoButton label={goLabel} />}
        {datalist}
      </form>
      <p className="search-field__status" role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
      {places.length > 0 && <PlaceResults places={places} onPickPlace={pickPlace} />}
    </div>
  );
}

function placeCountMessage(count: number, text: string): string {
  if (count === 0) {
    return `No places found for "${text}".`;
  }
  if (count === 1) {
    return "1 place found. Choose a result below.";
  }
  return `${count} places found. Choose a result below.`;
}

type GoButtonProps = { label: string };

function GoButton({ label }: GoButtonProps) {
  return (
    <button type="submit" className="search-field__go" aria-label={label}>
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <path d="M3 9H14M9.5 4.5L14 9L9.5 13.5" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

type PlaceResultsProps = {
  places: Place[];
  onPickPlace: (place: Place) => void;
};

function PlaceResults({ places, onPickPlace }: PlaceResultsProps) {
  return (
    <ul className="search-field__results" aria-label="Places">
      {places.map((place, index) => {
        const address = shortPlaceAddress(place);
        return (
          <li key={`${place.latitude},${place.longitude},${index}`}>
            <button type="button" className="search-field__result" onClick={() => onPickPlace(place)}>
              <span className="search-field__place-name">{place.name}</span>
              {address.length > 0 && <span className="search-field__address">{address}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
