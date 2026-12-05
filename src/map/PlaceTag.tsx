import { memo, useLayoutEffect, useRef } from "react";
import { localPoint } from "./localCoordinates.ts";
import { PLACE_TAG_WIDTH, placeTagOffset } from "./placeTagPosition.ts";
import { toWorld } from "./webMercator.ts";
import "./PlaceTag.css";

const SIGN_HEIGHT = 42;

type PlaceTagProps = {
  name: string;
  latitude: number;
  longitude: number;
  scale: number;
};

function keepSignOnScreen(group: SVGGElement, sign: SVGForeignObjectElement): () => void {
  const svg = group.ownerSVGElement;
  if (svg === null) {
    return () => {};
  }
  // Reading the map's box forces a layout, so read it once and again only when the map resizes,
  // not on every camera frame.
  let mapBounds = svg.getBoundingClientRect();
  function positionSign() {
    const matrix = group.getScreenCTM();
    if (matrix === null) {
      return;
    }
    const screenScale = Math.hypot(matrix.a, matrix.b);
    const offset = placeTagOffset(matrix.e, screenScale, mapBounds.left, mapBounds.right);
    const x = String(offset.x);
    const y = String(offset.y);
    if (sign.getAttribute("x") !== x) {
      sign.setAttribute("x", x);
    }
    if (sign.getAttribute("y") !== y) {
      sign.setAttribute("y", y);
    }
  }
  // Camera frames change ancestor transforms directly; flip the sign without rendering React.
  const cameraObserver = new MutationObserver(positionSign);
  let ancestor: Element | null = group.parentElement;
  while (ancestor !== null && ancestor !== svg) {
    cameraObserver.observe(ancestor, { attributes: true, attributeFilter: ["transform"] });
    ancestor = ancestor.parentElement;
  }
  const resizeObserver = new ResizeObserver(() => {
    mapBounds = svg.getBoundingClientRect();
    positionSign();
  });
  resizeObserver.observe(svg);
  positionSign();
  return () => {
    cameraObserver.disconnect();
    resizeObserver.disconnect();
  };
}

export const PlaceTag = memo(function PlaceTag({ name, latitude, longitude, scale }: PlaceTagProps) {
  const groupRef = useRef<SVGGElement>(null);
  const signRef = useRef<SVGForeignObjectElement>(null);
  const point = localPoint(toWorld({ latitude, longitude }));

  useLayoutEffect(() => {
    if (groupRef.current !== null && signRef.current !== null) {
      return keepSignOnScreen(groupRef.current, signRef.current);
    }
  }, [latitude, longitude, scale]);

  return <g ref={groupRef} className="place-tag" transform={`translate(${point.x} ${point.y}) scale(${1 / scale})`}>
    <path className="place-tag__pin" aria-hidden="true"
      d="M 0 0 C -3 -5 -9 -11 -9 -17 A 9 9 0 1 1 9 -17 C 9 -11 3 -5 0 0 Z" />
    <foreignObject ref={signRef} className="place-tag__sign" x={14} y={-34}
      width={PLACE_TAG_WIDTH} height={SIGN_HEIGHT}
      onPointerDownCapture={(event) => event.stopPropagation()}
      onDoubleClickCapture={(event) => event.stopPropagation()}>
      <div className="place-tag__content">
        <span className="place-tag__name" title={name}>{name}</span>
      </div>
    </foreignObject>
  </g>;
});
