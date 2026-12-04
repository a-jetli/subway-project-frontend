// Settings that may change without code changes elsewhere.

// OpenStreetMap can block an app without notice, so the tile address lives in this one place (TODO.md, tile rules).
export const TILE_URL_TEMPLATE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const TILE_VEIL_OPACITY = 0.3;

// Empty means "same address as the page": in development, Vite forwards /api to the backend.
// A deployed build sets VITE_API_BASE to the backend's address.
export const API_BASE: string = import.meta.env.VITE_API_BASE ?? "";
