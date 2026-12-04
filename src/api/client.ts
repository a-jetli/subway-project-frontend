import { API_BASE } from "../config.ts";
import type { Arrivals, Complex, Line, Route, Status, Train } from "./types.ts";
import {
  ApiDataError,
  parseArrivals,
  parseLines,
  parseRoutes,
  parseStations,
  parseStatus,
  parseTrains,
} from "./validate.ts";

export class ApiHttpError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(path: string, status: number, serverMessage: string | null) {
    let message = `GET ${path} failed with status ${status}`;
    if (serverMessage !== null) {
      message = `${message}: ${serverMessage}`;
    }
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
    this.path = path;
  }
}

function buildUrl(path: string): string {
  let base = API_BASE;
  if (base.endsWith("/")) {
    base = base.slice(0, -1);
  }
  return `${base}${path}`;
}

async function readServerErrorMessage(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    const hasErrorField = typeof body === "object" && body !== null && "error" in body;
    if (!hasErrorField) {
      return null;
    }
    const errorValue = (body as { error: unknown }).error;
    if (typeof errorValue === "string" && errorValue.length > 0) {
      return errorValue;
    }
  } catch {
    // Non-JSON error bodies (such as a proxy error page) fall back to the HTTP status alone.
  }
  return null;
}

async function fetchJson<T>(path: string, parse: (data: unknown) => T): Promise<T> {
  const url = buildUrl(path);
  const response = await fetch(url);
  if (response.status !== 200) {
    const serverMessage = await readServerErrorMessage(response);
    throw new ApiHttpError(path, response.status, serverMessage);
  }
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ApiDataError(path, "valid JSON");
  }
  return parse(data);
}

export function fetchStations(): Promise<Complex[]> {
  return fetchJson("/api/stations", parseStations);
}

export function fetchRoutes(): Promise<Route[]> {
  return fetchJson("/api/routes", parseRoutes);
}

export function fetchTrains(): Promise<Train[]> {
  return fetchJson("/api/trains", parseTrains);
}

export function fetchStatus(): Promise<Status> {
  return fetchJson("/api/status", parseStatus);
}

export function fetchArrivals(complexId: string): Promise<Arrivals> {
  const path = `/api/stations/${encodeURIComponent(complexId)}/arrivals`;
  return fetchJson(path, (data) => parseArrivals(data, path));
}

export function fetchLines(): Promise<Line[]> {
  return fetchJson("/api/lines", parseLines);
}
