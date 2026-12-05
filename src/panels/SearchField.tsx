import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, KeyboardEvent } from "react";
import { ApiHttpError, fetchPlaces } from "../api/client.ts";
import type { Place } from "../api/types.ts";
import { LineMarks } from "./LineMark.tsx";
import {
  matchStationOption,
  shortPlaceAddress,
  submitSearchQuery,
  suggestStations,
} from "./stationSearch.ts";
import type { StationSearchOption } from "./stationSearch.ts";
import "./SearchField.css";

const MAX_SUGGESTIONS = 8;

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

// One search box: matching station names list under the box while typing, and Enter on any other text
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
  const listboxId = useId();
  const [isFocused, setIsFocused] = useState(false);
  // Set by Escape and Tab; the next typed character brings the list back.
  const [suggestionsDismissed, setSuggestionsDismissed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const alreadyPicked = matchStationOption(query, options) !== null;
  let suggestions: StationSearchOption[] = [];
  if (!alreadyPicked && places.length === 0) {
    suggestions = suggestStations(query, options, MAX_SUGGESTIONS);
  }
  const showSuggestions = isFocused && !suggestionsDismissed && suggestions.length > 0;
  let activeOptionId: string | undefined;
  if (showSuggestions && activeIndex >= 0) {
    activeOptionId = optionId(listboxId, activeIndex);
  }

  useEffect(() => {
    if (activeOptionId !== undefined) {
      document.getElementById(activeOptionId)?.scrollIntoView({ block: "nearest" });
    }
  }, [activeOptionId]);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    return () => {
      requestCounterRef.current += 1;
    };
  }, []);

  function resetPlaceSearch() {
    requestCounterRef.current += 1;
    setPlaces([]);
    setStatus("");
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;
    setSuggestionsDismissed(false);
    setActiveIndex(-1);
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
    setStatus("Searching...");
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
      // The only 400 this box can cause: empty text never reaches the server.
      const tooLong = error instanceof ApiHttpError && error.status === 400;
      if (tooLong) {
        setStatus("That search is too long. Try fewer words.");
      } else if (error instanceof ApiHttpError && error.serverMessage !== null) {
        setStatus(error.serverMessage);
      } else {
        setStatus("Place search isn't working right now.");
      }
    }
  }

  function pickSuggestion(option: StationSearchOption) {
    resetPlaceSearch();
    setActiveIndex(-1);
    onQueryChange(option.label);
    onPickStation(option.groupId);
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

  function moveActiveRow(step: number) {
    const rowCount = suggestions.length;
    const lastRow = rowCount - 1;
    let next = activeIndex + step;
    if (activeIndex === -1 && step < 0) {
      next = lastRow;
    } else if (next > lastRow) {
      next = 0;
    } else if (next < 0) {
      next = lastRow;
    }
    setActiveIndex(next);
  }

  function handleSuggestionKey(event: KeyboardEvent<HTMLElement>): boolean {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActiveRow(1);
      return true;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActiveRow(-1);
      return true;
    }
    if (event.key === "Enter" && activeIndex >= 0 && activeIndex < suggestions.length) {
      event.preventDefault();
      pickSuggestion(suggestions[activeIndex]);
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setSuggestionsDismissed(true);
      setActiveIndex(-1);
      return true;
    }
    if (event.key === "Tab") {
      setSuggestionsDismissed(true);
      setActiveIndex(-1);
    }
    return false;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (showSuggestions) {
      const handled = handleSuggestionKey(event);
      if (handled) {
        return;
      }
    }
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
  let statusClass = "search-field__status";
  if (places.length > 0) {
    statusClass += " search-field__status--hidden";
  }

  return (
    <div className="search-field" onKeyDown={handleKeyDown}>
      <form className={formClassName} onSubmit={handleSubmit} role="search">
        <input
          ref={inputRef}
          type="search"
          className="search-field__input"
          role="combobox"
          aria-expanded={showSuggestions}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeOptionId}
          placeholder={placeholder}
          aria-label={placeholder}
          value={query}
          onChange={handleChange}
          onFocus={() => {
            setIsFocused(true);
            setSuggestionsDismissed(false);
          }}
          onBlur={() => setIsFocused(false)}
          autoComplete="off"
        />
        {showClear && (
          <button type="button" className="search-field__clear" aria-label="Clear search" onClick={clear}>
            ×
          </button>
        )}
        {goLabel !== null && <GoButton label={goLabel} />}
      </form>
      <p className={statusClass} role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
      <StationSuggestions
        listboxId={listboxId}
        suggestions={suggestions}
        visible={showSuggestions}
        activeIndex={activeIndex}
        onPick={pickSuggestion}
      />
      {places.length > 0 && <PlaceResults places={places} onPickPlace={pickPlace} />}
    </div>
  );
}

function placeCountMessage(count: number, text: string): string {
  if (count === 0) {
    return `No places found for "${text}".`;
  }
  if (count === 1) {
    return "1 place found.";
  }
  return `${count} places found.`;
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

function optionId(listboxId: string, index: number): string {
  return `${listboxId}-option-${index}`;
}

type StationSuggestionsProps = {
  listboxId: string;
  suggestions: StationSearchOption[];
  visible: boolean;
  activeIndex: number;
  onPick: (option: StationSearchOption) => void;
};

// Always rendered so the input's aria-controls points at a real element; hidden when closed.
function StationSuggestions({ listboxId, suggestions, visible, activeIndex, onPick }: StationSuggestionsProps) {
  return (
    <ul id={listboxId} className="search-field__suggestions" role="listbox" aria-label="Stations" hidden={!visible}>
      {visible &&
        suggestions.map((option, index) => {
          const isActive = index === activeIndex;
          let className = "search-field__suggestion";
          if (isActive) {
            className = `${className} search-field__suggestion--active`;
          }
          return (
            <li
              key={option.groupId}
              id={optionId(listboxId, index)}
              role="option"
              aria-selected={isActive}
              className={className}
              // preventDefault keeps focus in the input, so the list doesn't close on blur before the pick.
              onMouseDown={(event) => {
                event.preventDefault();
                onPick(option);
              }}
            >
              <span className="search-field__suggestion-label">{option.label}</span>
              <span className="search-field__suggestion-marks">
                <LineMarks routeIds={option.routeIds} />
              </span>
            </li>
          );
        })}
    </ul>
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
