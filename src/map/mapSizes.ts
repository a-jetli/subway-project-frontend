// Every size on the map comes from one zoom percentage, so lines, dots, and labels
// always grow and shrink together. Sizes are screen pixels; callers divide by the
// camera scale to get map units.

// Camera scale with the whole city in view, and the scale where sizes stop growing.
export const CITY_SCALE = 0.025;
export const STREET_SCALE = 1.5;
// Shared lanes braid into one ribbon at CITY_SCALE and are fully apart by this scale.
export const LANES_APART_SCALE = 0.06;

export const MIN_LINE_WIDTH = 2;
export const MAX_LINE_WIDTH = 6;
export const MIN_LABEL_SIZE = 14;
export const MAX_LABEL_SIZE = 17;
export const FOCUS_MULTIPLIER = 1.4;

// Dot radius as a multiple of the line width: ordinary stop, transfer, major junction.
export const DOT_TO_LINE = [1, 1.3, 1.6];
// Dark edge on each side of a line, and around a dot, as a multiple of the line width.
export const EDGE_TO_LINE = 0.35;
const BRAIDED_GAP_TO_LINE = 0.35;
// Width of the light outline behind label text, in screen pixels.
const LABEL_HALO = 3;

// Zoom is redrawn in quarter steps: sizes and lane paths stay fixed between steps
// and the camera transform scales them, so a zoom frame does almost no work.
const STEPS_PER_DOUBLING = 4;

export type MapSizes = {
  lineWidth: number;
  casingWidth: number;
  dotRadii: number[];
  dotOutline: number;
  labelSize: number;
  labelHalo: number;
  laneGap: number;
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function between(low: number, high: number, amount: number): number {
  return low + (high - low) * amount;
}

// 0 with the whole city in view, 1 at street level, on a log scale because each zoom step doubles.
export function zoomPercent(scale: number): number {
  const zoomedIn = Math.log2(scale / CITY_SCALE);
  const fullRange = Math.log2(STREET_SCALE / CITY_SCALE);
  return clamp01(zoomedIn / fullRange);
}

function laneSeparation(scale: number): number {
  const zoomedIn = Math.log2(scale / CITY_SCALE);
  const separateRange = Math.log2(LANES_APART_SCALE / CITY_SCALE);
  return clamp01(zoomedIn / separateRange);
}

export function mapSizes(scale: number, focused = false): MapSizes {
  const percent = zoomPercent(scale);
  const baseLineWidth = between(MIN_LINE_WIDTH, MAX_LINE_WIDTH, percent);
  let multiplier = 1;
  if (focused) {
    multiplier = FOCUS_MULTIPLIER;
  }
  const lineWidth = baseLineWidth * multiplier;
  const edge = lineWidth * EDGE_TO_LINE;
  const dotRadii: number[] = [];
  for (const ratio of DOT_TO_LINE) {
    dotRadii.push(lineWidth * ratio);
  }
  // The lane gap ignores focus, so a focused line grows in place instead of shifting.
  const apartGap = baseLineWidth * (1 + 2 * EDGE_TO_LINE);
  const braidedGap = baseLineWidth * BRAIDED_GAP_TO_LINE;
  return {
    lineWidth,
    casingWidth: lineWidth + 2 * edge,
    dotRadii,
    dotOutline: edge,
    labelSize: between(MIN_LABEL_SIZE, MAX_LABEL_SIZE, percent),
    labelHalo: LABEL_HALO,
    laneGap: between(braidedGap, apartGap, laneSeparation(scale)),
  };
}

export function zoomStep(scale: number): number {
  return Math.round(Math.log2(scale) * STEPS_PER_DOUBLING);
}

export function stepScale(step: number): number {
  return 2 ** (step / STEPS_PER_DOUBLING);
}
