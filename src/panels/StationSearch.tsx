import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";
import type { Complex } from "../api/types.ts";
import {
  buildStationOptions,
  matchStationOption,
  submitStationQuery,
} from "./stationSearch.ts";
import "./StationSearch.css";

const DATALIST_ID = "station-search-datalist";

type StationSearchProps = {
  stations: Complex[];
  selectedComplexId: string | null;
  onSelectComplex: (complexId: string) => void;
};

export function StationSearch({
  stations,
  selectedComplexId,
  onSelectComplex,
}: StationSearchProps) {
  const [query, setQuery] = useState<string>("");
  const previousSelectedIdRef = useRef<string | null>(selectedComplexId);

  const options = useMemo(() => buildStationOptions(stations), [stations]);

  useEffect(() => {
    const wasSelected = previousSelectedIdRef.current !== null;
    previousSelectedIdRef.current = selectedComplexId;
    if (wasSelected && selectedComplexId === null) {
      setQuery("");
    }
  }, [selectedComplexId]);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const nextValue = event.target.value;
    setQuery(nextValue);
    const exactMatch = matchStationOption(nextValue, options);
    if (exactMatch !== null) {
      onSelectComplex(exactMatch.complexId);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const match = submitStationQuery(query, options);
    if (match !== null) {
      setQuery(match.label);
      onSelectComplex(match.complexId);
    }
  }

  return (
    <header className="station-search">
      <h1 className="station-search__title">NYC subway map</h1>
      <form className="station-search__form" onSubmit={handleSubmit} role="search">
        <input
          type="search"
          className="station-search__input"
          list={DATALIST_ID}
          placeholder="Search stations"
          aria-label="Search stations"
          value={query}
          onChange={handleChange}
          autoComplete="off"
        />
        <datalist id={DATALIST_ID}>
          {options.map((option) => (
            <option key={option.complexId} value={option.label} />
          ))}
        </datalist>
      </form>
    </header>
  );
}
