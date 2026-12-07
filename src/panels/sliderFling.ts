// Momentum for the stop slider: a quick release keeps the line sliding a few stops.
// Positions and speeds are in columns, one column per stop along the rail.

// Slower releases than this (0.3px per ms at 40px per stop) stop where the finger let go.
// Times FLING_REACH_MS it is just over one stop, so any fling reaches at least the next stop.
const MIN_FLING_SPEED = 0.0075;
// How far a fling carries per unit of release speed. Lower than the map's fling so a
// flick moves a few stops, not half the line.
const FLING_REACH_MS = 150;
// A fling travels at most a quarter of the route, within these bounds: short lines still
// move a few stops, long lines never skip more than a screenful.
const FEWEST_MAX_STOPS = 3;
const MOST_MAX_STOPS = 10;

export type FlingRange = { firstColumn: number; lastColumn: number; stopCount: number };

function maxFlingStops(stopCount: number): number {
  const quarterOfRoute = Math.round(stopCount / 4);
  return Math.min(MOST_MAX_STOPS, Math.max(FEWEST_MAX_STOPS, quarterOfRoute));
}

// Where the line should come to rest after a release, or null when the release was too
// slow to fling. The caller snaps the result to the nearest stop.
export function flingColumn(releaseColumn: number, velocity: number, range: FlingRange): number | null {
  const speed = Math.abs(velocity);
  if (speed < MIN_FLING_SPEED) {
    return null;
  }
  const direction = Math.sign(velocity);
  const travel = Math.min(maxFlingStops(range.stopCount), speed * FLING_REACH_MS);
  const target = releaseColumn + direction * travel;
  return Math.min(range.lastColumn, Math.max(range.firstColumn, target));
}

// Longer flings glide a little longer, so the speed at release roughly carries over.
export function flingGlideMs(distanceInColumns: number): number {
  const duration = 260 + 45 * Math.abs(distanceInColumns);
  return Math.min(700, duration);
}
