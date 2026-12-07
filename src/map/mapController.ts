import { PHONE_MAX_WIDTH } from "../config.ts";
import {
  CITY_BOUNDS,
  FLIGHT_DURATION,
  MAX_ZOOM,
  NO_INSETS,
  SERVICE_AREA,
  centerOnPoint,
  clampZoom,
  fitBounds,
  flightCamera,
  keepCenterInside,
  panCamera,
  stepFling,
  zoomAroundPoint,
} from "./camera.ts";
import type { Camera, Insets, Size } from "./camera.ts";
import { MAP_ORIGIN } from "./localCoordinates.ts";
import { zoomStep } from "./mapSizes.ts";
import { toWorld } from "./webMercator.ts";
import type { Bounds, Coordinates, Point, View } from "./webMercator.ts";


type ControllerOptions = {
  svg: SVGSVGElement;
  // Every group that moves with the camera: the tiles and the overlay sit in separate groups so the
  // tile filter can wrap its group from outside the camera scale (design.md, Base map rendering).
  cameraGroups: SVGGElement[];
  onView: (view: View) => void;
  // Called when the camera crosses a quarter-zoom step, the only time map sizes and lane paths are redrawn.
  onZoomStep: (step: number) => void;
  onClear: () => void;
  insets?: Insets;
};
type Flight = { start: Camera; end: Camera; startedAt: number; duration: number; anchor: Point | null };
type Pointer = { point: Point; start: Point; moved: boolean; startedOnEmpty: boolean };
export type MapController = {
  zoomBy: (factor: number) => void;
  flyToBounds: (bounds: Bounds) => void;
  flyToPoint: (coordinates: Coordinates, minimumZoom: number, duration: number) => void;
  setInsets: (insets: Insets) => void;
  destroy: () => void;
};

export function createMapController(options: ControllerOptions): MapController {
  const { svg, cameraGroups, onView, onZoomStep, onClear } = options;
  const origin = MAP_ORIGIN;
  let drawnStep: number | null = null;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let size: Size = { width: 1, height: 1 };
  let insets = options.insets ?? NO_INSETS;
  let camera = fitBounds(CITY_BOUNDS, size, insets, 0);
  let fittedBounds: Bounds | null = CITY_BOUNDS;
  let frameId = 0;
  let previousFrameTime = 0;
  let flight: Flight | null = null;
  // Where a flyToPoint flight is headed, so a panel that opens mid-flight can re-aim it.
  let pointTarget: { point: Point; zoom: number } | null = null;
  let velocity: Point = { x: 0, y: 0 };
  let lastPointerTime = 0;
  let hadPinch = false;
  const pointers = new Map<number, Pointer>();

  function padding(): number {
    return size.width < PHONE_MAX_WIDTH ? 14 : 56;
  }

  function limits() {
    const city = fitBounds(CITY_BOUNDS, size, insets, padding());
    return { min: Math.min(MAX_ZOOM, city.zoom * 0.7), max: MAX_ZOOM };
  }

  function requestFrame() {
    if (frameId === 0) {
      previousFrameTime = performance.now();
      frameId = requestAnimationFrame(drawFrame);
    }
  }

  function stopMotion() {
    flight = null;
    velocity = { x: 0, y: 0 };
  }

  function drawFrame(now: number) {
    const elapsedFrame = now - previousFrameTime;
    previousFrameTime = now;
    advanceMotion(now, elapsedFrame);
    keepInServiceArea();
    drawCamera();
    const hasFling = pointers.size === 0 && (velocity.x !== 0 || velocity.y !== 0);
    if (!reducedMotion.matches && (flight !== null || hasFling)) {
      frameId = requestAnimationFrame(drawFrame);
    } else {
      frameId = 0;
    }
  }

  function advanceMotion(now: number, elapsedFrame: number) {
    if (reducedMotion.matches) {
      if (flight !== null) {
        camera = flight.end;
      }
      stopMotion();
    }
    if (flight !== null) {
      const elapsed = now - flight.startedAt;
      camera = flightCamera(flight.start, flight.end, elapsed, flight.duration);
      if (flight.anchor !== null) {
        camera = zoomAroundPoint(flight.start, flight.anchor, camera.zoom, size, limits());
      }
      if (elapsed >= flight.duration) {
        flight = null;
      }
    } else if (pointers.size === 0 && Math.hypot(velocity.x, velocity.y) > 0.01) {
      const next = stepFling(camera, velocity, elapsedFrame);
      camera = next.camera;
      velocity = next.velocity;
    } else if (pointers.size === 0) {
      velocity = { x: 0, y: 0 };
    }
  }

  // A fling that reaches the edge stops there, with no bounce.
  function keepInServiceArea() {
    const kept = keepCenterInside(camera, SERVICE_AREA);
    if (kept.center.x !== camera.center.x) {
      velocity = { x: 0, y: velocity.y };
    }
    if (kept.center.y !== camera.center.y) {
      velocity = { x: velocity.x, y: 0 };
    }
    camera = kept;
  }

  function drawCamera() {
    const x = size.width / 2 - (camera.center.x - origin.x) * camera.zoom;
    const y = size.height / 2 - (camera.center.y - origin.y) * camera.zoom;
    const transform = `translate(${x} ${y}) scale(${camera.zoom})`;
    for (const group of cameraGroups) {
      group.setAttribute("transform", transform);
    }
    const step = zoomStep(camera.zoom);
    if (step !== drawnStep) {
      drawnStep = step;
      onZoomStep(step);
    }
    onView({ ...camera, ...size });
  }

  function startFlight(end: Camera, anchor: Point | null = null, duration = FLIGHT_DURATION) {
    stopMotion();
    pointTarget = null;
    if (reducedMotion.matches) {
      camera = end;
    } else {
      flight = { start: camera, end, startedAt: performance.now(), duration, anchor };
    }
    requestFrame();
  }

  function flyToBounds(bounds: Bounds) {
    fittedBounds = bounds;
    const fitted = fitBounds(bounds, size, insets, padding(), limits());
    startFlight(fitted);
  }

  // Keeps the current zoom unless it is below minimumZoom, so stepping along a line pans
  // instead of zooming in and out at every stop.
  function flyToPoint(coordinates: Coordinates, minimumZoom: number, duration: number) {
    fittedBounds = null;
    const zoom = clampZoom(Math.max(camera.zoom, minimumZoom), limits());
    const point = toWorld(coordinates);
    startFlight(centerOnPoint(point, zoom, insets), null, duration);
    pointTarget = { point, zoom };
  }

  function zoomAt(factor: number, point: Point) {
    fittedBounds = null;
    const end = zoomAroundPoint(camera, point, camera.zoom * factor, size, limits());
    startFlight(end, point);
  }

  function zoomBy(factor: number) {
    const x = (size.width + insets.left - insets.right) / 2;
    const y = (size.height + insets.top - insets.bottom) / 2;
    zoomAt(factor, { x, y });
  }

  function localPoint(event: { clientX: number; clientY: number }): Point {
    const rectangle = svg.getBoundingClientRect();
    return { x: event.clientX - rectangle.left, y: event.clientY - rectangle.top };
  }

  function pointerDown(event: PointerEvent) {
    if (event.button !== 0) {
      return;
    }
    stopMotion();
    svg.dataset.mapMoved = "false";
    delete svg.dataset.emptyTap;
    const point = localPoint(event);
    pointers.set(event.pointerId, { point, start: point, moved: false, startedOnEmpty: event.target === svg });
    lastPointerTime = event.timeStamp;
    if (pointers.size > 1) {
      hadPinch = true;
    }
    svg.classList.add("map-view__canvas--dragging");
  }

  function pinchPoints(): Point[] {
    const points: Point[] = [];
    for (const pointer of pointers.values()) {
      points.push(pointer.point);
      if (points.length === 2) {
        break;
      }
    }
    return points;
  }

  function movePinch(before: Point[], after: Point[]) {
    const beforeMidpoint = { x: (before[0].x + before[1].x) / 2, y: (before[0].y + before[1].y) / 2 };
    const afterMidpoint = { x: (after[0].x + after[1].x) / 2, y: (after[0].y + after[1].y) / 2 };
    const beforeDistance = Math.hypot(before[1].x - before[0].x, before[1].y - before[0].y);
    const afterDistance = Math.hypot(after[1].x - after[0].x, after[1].y - after[0].y);
    if (beforeDistance < 1 || afterDistance < 1) {
      return;
    }
    const zoom = camera.zoom * afterDistance / beforeDistance;
    camera = zoomAroundPoint(camera, beforeMidpoint, zoom, size, limits());
    camera = panCamera(camera, { x: afterMidpoint.x - beforeMidpoint.x, y: afterMidpoint.y - beforeMidpoint.y });
  }

  function pointerMove(event: PointerEvent) {
    const pointer = pointers.get(event.pointerId);
    if (pointer === undefined) {
      return;
    }
    const before = pinchPoints();
    const point = localPoint(event);
    const movement = { x: point.x - pointer.point.x, y: point.y - pointer.point.y };
    pointer.point = point;
    if (Math.hypot(point.x - pointer.start.x, point.y - pointer.start.y) > 4) {
      pointer.moved = true;
      svg.dataset.mapMoved = "true";
      fittedBounds = null;
    }
    if (pointer.moved && !svg.hasPointerCapture(event.pointerId)) {
      svg.setPointerCapture(event.pointerId);
    }
    if (pointers.size >= 2) {
      movePinch(before, pinchPoints());
    } else {
      camera = panCamera(camera, movement);
      const elapsed = Math.max(1, event.timeStamp - lastPointerTime);
      velocity = { x: movement.x / elapsed, y: movement.y / elapsed };
    }
    lastPointerTime = event.timeStamp;
    requestFrame();
  }

  function pointerUp(event: PointerEvent) {
    const pointer = pointers.get(event.pointerId);
    if (pointer === undefined) {
      return;
    }
    pointers.delete(event.pointerId);
    if (svg.hasPointerCapture(event.pointerId)) {
      svg.releasePointerCapture(event.pointerId);
    }
    const canceled = event.type !== "pointerup";
    const emptyTap = pointer.startedOnEmpty && !pointer.moved && !hadPinch && !canceled;
    if (emptyTap) {
      svg.dataset.emptyTap = "true";
    }
    if (pointers.size > 0 || hadPinch || canceled || reducedMotion.matches || event.timeStamp - lastPointerTime > 80) {
      velocity = { x: 0, y: 0 };
    }
    if (pointers.size === 0) {
      hadPinch = false;
      svg.classList.remove("map-view__canvas--dragging");
    }
    requestFrame();
  }

  // A touch that starts on a line, dot, or train is captured by that element. Moving the capture to
  // the map fires lostpointercapture on the element, which bubbles here; ending the pointer then
  // dropped one finger from a pinch. Only the map's own lost capture ends a pointer.
  function lostCapture(event: PointerEvent) {
    if (event.target !== svg) {
      return;
    }
    pointerUp(event);
  }

  function click(event: MouseEvent) {
    if (svg.dataset.emptyTap === "true" && event.target === svg) {
      onClear();
    }
    delete svg.dataset.emptyTap;
  }

  function wheel(event: WheelEvent) {
    fittedBounds = null;
    event.preventDefault();
    stopMotion();
    let delta = event.deltaY;
    if (event.deltaMode === 1) {
      delta *= 16;
    }
    if (event.deltaMode === 2) {
      delta *= size.height;
    }
    const factor = Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.002);
    camera = zoomAroundPoint(camera, localPoint(event), camera.zoom * factor, size, limits());
    requestFrame();
  }

  function doubleClick(event: MouseEvent) {
    event.preventDefault();
    zoomAt(1.8, localPoint(event));
  }

  function keyDown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      stopMotion();
      onClear();
    }
  }

  function resize() {
    const rectangle = svg.getBoundingClientRect();
    if (rectangle.width <= 0 || rectangle.height <= 0) {
      return;
    }
    size = { width: rectangle.width, height: rectangle.height };
    svg.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
    stopMotion();
    fitAfterLayoutChange();
  }

  function setInsets(nextInsets: Insets) {
    insets = nextInsets;
    fitAfterLayoutChange();
  }

  function fitAfterLayoutChange() {
    if (flight !== null && pointTarget !== null) {
      flight.end = centerOnPoint(pointTarget.point, pointTarget.zoom, insets);
      return;
    }
    if (fittedBounds === null) {
      stopMotion();
      camera.zoom = clampZoom(camera.zoom, limits());
      requestFrame();
      return;
    }
    const fitted = fitBounds(fittedBounds, size, insets, padding(), limits());
    // A panel opening mid-flight (a station board) changes the free area: aim the
    // flight at the new spot instead of jumping there.
    if (flight !== null) {
      flight.end = fitted;
      return;
    }
    stopMotion();
    camera = fitted;
    requestFrame();
  }

  svg.addEventListener("pointerdown", pointerDown);
  svg.addEventListener("pointermove", pointerMove);
  // On the window: a press that starts on the map can end over a panel.
  window.addEventListener("pointerup", pointerUp);
  window.addEventListener("pointercancel", pointerUp);
  svg.addEventListener("lostpointercapture", lostCapture);
  svg.addEventListener("click", click);
  svg.addEventListener("wheel", wheel, { passive: false });
  svg.addEventListener("dblclick", doubleClick);
  window.addEventListener("keydown", keyDown);
  const observer = new ResizeObserver(resize);
  observer.observe(svg);
  resize();

  function destroy() {
    if (frameId !== 0) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
    observer.disconnect();
    svg.removeEventListener("pointerdown", pointerDown);
    svg.removeEventListener("pointermove", pointerMove);
    window.removeEventListener("pointerup", pointerUp);
    window.removeEventListener("pointercancel", pointerUp);
    svg.removeEventListener("lostpointercapture", lostCapture);
    svg.removeEventListener("click", click);
    svg.removeEventListener("wheel", wheel);
    svg.removeEventListener("dblclick", doubleClick);
    window.removeEventListener("keydown", keyDown);
  }

  return { zoomBy, flyToBounds, flyToPoint, setInsets, destroy };
}
