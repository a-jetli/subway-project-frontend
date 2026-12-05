export const PLACE_TAG_WIDTH = 220;
const PIN_GAP = 14;
const SCREEN_MARGIN = 8;

export function placeTagOffset(pinX: number, screenScale: number, screenLeft: number, screenRight: number): { x: number; y: number } {
  const minimumLeft = screenLeft + SCREEN_MARGIN;
  const maximumRight = screenRight - SCREEN_MARGIN;
  const tagWidth = PLACE_TAG_WIDTH * screenScale;
  const rightSide = pinX + PIN_GAP * screenScale;
  const leftSide = pinX - (PIN_GAP + PLACE_TAG_WIDTH) * screenScale;
  if (rightSide >= minimumLeft && rightSide + tagWidth <= maximumRight) {
    return { x: PIN_GAP, y: -34 };
  }
  if (leftSide >= minimumLeft && leftSide + tagWidth <= maximumRight) {
    return { x: -PIN_GAP - PLACE_TAG_WIDTH, y: -34 };
  }

  const centeredLeft = pinX - tagWidth / 2;
  const clampedLeft = Math.max(minimumLeft, Math.min(centeredLeft, maximumRight - tagWidth));
  return { x: (clampedLeft - pinX) / screenScale, y: 8 };
}
