// Line colors from design.md (decided 2026-12-04).
// Lighter shades in the same family as MTA's so letters pass 5.6:1+ on ink (#1C2531)
// without copying MTA's trademarked bullet look.

export const UNKNOWN_LINE_COLOR = "#B4BCC6";

const LINE_COLORS: Record<string, string> = {
  "1": "#FF7264",
  "2": "#FF7264",
  "3": "#FF7264",

  "4": "#4FD394",
  "5": "#4FD394",
  "6": "#4FD394",
  "6X": "#4FD394",

  "7": "#D08AE0",
  "7X": "#D08AE0",

  A: "#5EA6FF",
  C: "#5EA6FF",
  E: "#5EA6FF",

  B: "#FFA052",
  D: "#FFA052",
  F: "#FFA052",
  FX: "#FFA052",
  M: "#FFA052",

  G: "#B2DC50",

  J: "#C48F68",
  Z: "#C48F68",

  L: "#C2BDB5",
  S: "#C2BDB5",
  FS: "#C2BDB5",
  GS: "#C2BDB5",
  H: "#C2BDB5",

  N: "#F0E65E",
  Q: "#F0E65E",
  R: "#F0E65E",
  W: "#F0E65E",

  SI: "#A9A4FF",
  SIR: "#A9A4FF",
};

const DISPLAY_LABELS: Record<string, string> = {
  FS: "S",
  GS: "S",
  H: "S",
  SI: "SIR",
};

// Express variants like "6X" or "FX" belong to their single-character parent route ("6", "F").
export function expressParentRouteId(routeId: string): string | null {
  const normalized = routeId.toUpperCase();
  if (normalized.length === 2 && normalized.endsWith("X")) {
    return normalized.slice(0, 1);
  }
  return null;
}

export function lineColor(routeId: string): string {
  const normalized = routeId.trim().toUpperCase();
  const exact = LINE_COLORS[normalized];
  if (exact !== undefined) {
    return exact;
  }

  // Unknown express variants (such as "5X") inherit their parent line's color.
  const parentId = expressParentRouteId(normalized);
  if (parentId !== null) {
    const parentColor = LINE_COLORS[parentId];
    if (parentColor !== undefined) {
      return parentColor;
    }
  }

  return UNKNOWN_LINE_COLOR;
}

export function lineLabel(routeId: string): string {
  const normalized = routeId.trim().toUpperCase();
  const special = DISPLAY_LABELS[normalized];
  if (special !== undefined) {
    return special;
  }
  return normalized;
}

// Families together, in the order riders know them. Shuttles (GS, FS, H) and the SIR go last.
const LINE_ORDER = [
  "1", "2", "3", "4", "5", "6", "6X", "7", "7X",
  "A", "C", "E", "B", "D", "F", "FX", "M",
  "G", "J", "Z", "L", "N", "Q", "R", "W",
  "GS", "FS", "H", "SI",
];

function lineOrderIndex(routeId: string): number {
  const index = LINE_ORDER.indexOf(routeId.toUpperCase());
  if (index === -1) {
    return LINE_ORDER.length;
  }
  return index;
}

// For sort(): puts route IDs in LINE_ORDER.
export function compareLineOrder(firstRouteId: string, secondRouteId: string): number {
  return lineOrderIndex(firstRouteId) - lineOrderIndex(secondRouteId);
}
