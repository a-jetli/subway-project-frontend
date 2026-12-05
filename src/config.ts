// Settings that may change without code changes elsewhere.

// OpenStreetMap can block an app without notice, so the tile address lives in this one place (TODO.md, tile rules).
export const TILE_URL_TEMPLATE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
// OSM's standard style is busy (pink roads, icons), so its colors are muted to keep our lines in front (owner, 2026-12-05).
export const TILE_FILTER = "saturate(0.35) brightness(1.12) contrast(0.85)";

// Empty means "same address as the page": in development, Vite forwards /api to the backend.
// A deployed build sets VITE_API_BASE to the backend's address.
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? "";

// Matches the 699px phone breakpoint in the CSS.
export const PHONE_MAX_WIDTH = 700;
