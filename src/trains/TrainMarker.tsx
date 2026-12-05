type TrainMarkerShapeProps = {
  // Nose to tail, in the units of the SVG it is drawn in. The height is a little over half of this.
  length: number;
  color: string;
  // Ghost and unassigned trains: a report, not a sighting.
  isHollow: boolean;
  // Dash pattern of the outline when hollow, in the same units.
  dash: string;
};

// The front car of a train seen from above, centered on (0, 0) and pointing along +x:
// a body with a rounded nose and a curved windshield inside it. The caller rotates it
// and sets the outline's stroke width (a plain SVG attribute, inherited from the parent).
// Only the top half of each curve is spelled out; the bottom half mirrors it.
export function TrainMarkerShape({ length, color, isHollow, dash }: TrainMarkerShapeProps) {
  const halfLength = length / 2;
  const halfHeight = length * 0.29;
  const backCorner = halfHeight * 0.25;
  const noseLength = halfHeight * 1.5;
  const noseTipHalf = halfHeight * 0.2;
  const noseStart = halfLength - noseLength;

  const body = [
    `M ${-halfLength + backCorner} ${-halfHeight}`,
    `L ${noseStart} ${-halfHeight}`,
    `C ${noseStart + noseLength * 0.45} ${-halfHeight} ${halfLength} ${-halfHeight * 0.55} ${halfLength} ${-noseTipHalf}`,
    `L ${halfLength} ${noseTipHalf}`,
    `C ${halfLength} ${halfHeight * 0.55} ${noseStart + noseLength * 0.45} ${halfHeight} ${noseStart} ${halfHeight}`,
    `L ${-halfLength + backCorner} ${halfHeight}`,
    `Q ${-halfLength} ${halfHeight} ${-halfLength} ${halfHeight - backCorner}`,
    `L ${-halfLength} ${-halfHeight + backCorner}`,
    `Q ${-halfLength} ${-halfHeight} ${-halfLength + backCorner} ${-halfHeight}`,
    "Z",
  ].join(" ");

  // The windshield follows the nose curve, a small gap inside it, and bows backward along its rear edge.
  const gap = halfHeight * 0.36;
  const windowHalfHeight = halfHeight - gap;
  const windowBack = noseStart - halfHeight * 0.1;
  const windowTipHalf = noseTipHalf * 0.6;
  const windowFront = halfLength - gap;

  const windshield = [
    `M ${windowBack} ${-windowHalfHeight}`,
    `L ${noseStart} ${-windowHalfHeight}`,
    `C ${noseStart + noseLength * 0.4} ${-windowHalfHeight} ${windowFront} ${-halfHeight * 0.45} ${windowFront} ${-windowTipHalf}`,
    `L ${windowFront} ${windowTipHalf}`,
    `C ${windowFront} ${halfHeight * 0.45} ${noseStart + noseLength * 0.4} ${windowHalfHeight} ${noseStart} ${windowHalfHeight}`,
    `L ${windowBack} ${windowHalfHeight}`,
    `Q ${windowBack - halfHeight * 0.35} 0 ${windowBack} ${-windowHalfHeight}`,
    "Z",
  ].join(" ");

  let bodyFill = color;
  let outline = "var(--color-map-ink)";
  let windowFill = "var(--color-map-ink)";
  let dashArray: string | undefined;
  if (isHollow) {
    bodyFill = "var(--color-map-ink)";
    outline = color;
    windowFill = color;
    dashArray = dash;
  }

  return <>
    <path d={body} fill={bodyFill} stroke={outline} strokeDasharray={dashArray} strokeLinejoin="round" />
    <path d={windshield} fill={windowFill} />
  </>;
}
