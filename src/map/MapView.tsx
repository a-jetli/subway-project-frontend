import { memo, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { TILE_FILTER, TILE_URL_TEMPLATE } from "../config.ts";
import { CITY_BOUNDS, NO_INSETS } from "./camera.ts";
import type { Insets } from "./camera.ts";
import { localPoint } from "./localCoordinates.ts";
import { createMapController } from "./mapController.ts";
import { stepScale } from "./mapSizes.ts";
import type { MapController } from "./mapController.ts";
import { TILE_SIZE, WORLD_ZOOM, tileKey, visibleTiles } from "./webMercator.ts";
import type { Bounds, Coordinates, Tile, View } from "./webMercator.ts";
import "./MapView.css";

export type MapViewHandle = {
  flyToBounds: (bounds: Bounds) => void;
  flyToPoint: (coordinates: Coordinates, minimumZoom: number, duration: number) => void;
};

export type MapViewProps = {
  // The overlay is drawn at the current quarter-zoom step scale; the camera transform scales it in between.
  children?: ReactNode | ((scale: number) => ReactNode);
  ref?: Ref<MapViewHandle>;
  insets?: Insets;
  statusSlot?: ReactNode;
  onClear?: () => void;
  onScaleChange?: (scale: number) => void;
};

type TileSet = { signature: string; current: Tile[]; previous: Tile[] };
type TileImagesProps = { tiles: Tile[]; onLoad?: (key: string) => void };
const EMPTY_TILES: TileSet = { signature: "", current: [], previous: [] };

function tileSignature(tiles: Tile[]): string {
  if (tiles.length === 0) {
    return "empty";
  }
  return `${tileKey(tiles[0])}:${tileKey(tiles[tiles.length - 1])}`;
}

function tileUrl(tile: Tile): string {
  const withZoom = TILE_URL_TEMPLATE.replace("{z}", String(tile.z));
  const withX = withZoom.replace("{x}", String(tile.x));
  return withX.replace("{y}", String(tile.y));
}

function tilesStillVisible(tiles: Tile[], view: View): Tile[] {
  const visibleKeys = new Set<string>();
  const zooms = new Set<number>();
  for (const tile of tiles) {
    zooms.add(tile.z);
  }
  for (const zoom of zooms) {
    for (const tile of visibleTiles(view, zoom)) {
      visibleKeys.add(tileKey(tile));
    }
  }
  const remaining: Tile[] = [];
  for (const tile of tiles) {
    if (visibleKeys.has(tileKey(tile))) {
      remaining.push(tile);
    }
  }
  return remaining;
}

function allTilesLoaded(tiles: Tile[], loaded: ReadonlySet<string>): boolean {
  for (const tile of tiles) {
    if (!loaded.has(tileKey(tile))) {
      return false;
    }
  }
  return true;
}

function previousTiles(old: TileSet, tileZoom: number, loaded: ReadonlySet<string>): Tile[] {
  if (old.current.length === 0) {
    return [];
  }
  if (old.current[0].z === tileZoom) {
    return old.previous;
  }
  const previous: Tile[] = [];
  for (const tile of old.current) {
    if (loaded.has(tileKey(tile))) {
      previous.push(tile);
    }
  }
  return previous;
}

function retainedLoadedKeys(tiles: Tile[], loaded: ReadonlySet<string>): Set<string> {
  const retained = new Set<string>();
  for (const tile of tiles) {
    const key = tileKey(tile);
    if (loaded.has(key)) {
      retained.add(key);
    }
  }
  return retained;
}

// memo: App re-renders MapView every second for its clock, but the tiles change only on pan and zoom.
const TileImages = memo(function TileImages({ tiles, onLoad }: TileImagesProps) {
  return tiles.map((tile) => {
    const size = TILE_SIZE * 2 ** (WORLD_ZOOM - tile.z);
    const key = tileKey(tile);
    const point = localPoint({ x: tile.x * size, y: tile.y * size });
    return (
      <image
        key={key}
        href={tileUrl(tile)}
        x={point.x}
        y={point.y}
        width={size}
        height={size}
        onLoad={() => onLoad?.(key)}
      />
    );
  });
});

// Children use localPoint(toWorld()) coordinates. Function children receive the current quarter-zoom step scale.
export function MapView({ children, ref, insets = NO_INSETS, statusSlot, onClear, onScaleChange }: MapViewProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const tileGroupRef = useRef<SVGGElement>(null);
  const groupRef = useRef<SVGGElement>(null);
  const controllerRef = useRef<MapController | null>(null);
  const onClearRef = useRef(onClear);
  const onScaleChangeRef = useRef(onScaleChange);
  const insetsRef = useRef(insets);
  const tileSetRef = useRef<TileSet>(EMPTY_TILES);
  const loadedRef = useRef(new Set<string>());
  const [tileSet, setTileSet] = useState(EMPTY_TILES);
  const [zoomStepNumber, setZoomStepNumber] = useState<number | null>(null);

  useEffect(() => {
    onClearRef.current = onClear;
  }, [onClear]);
  useEffect(() => {
    onScaleChangeRef.current = onScaleChange;
  }, [onScaleChange]);
  useEffect(() => {
    insetsRef.current = insets;
    controllerRef.current?.setInsets(insets);
  }, [insets]);

  useImperativeHandle(ref, () => ({
    flyToBounds: (bounds) => controllerRef.current?.flyToBounds(bounds),
    flyToPoint: (coordinates, minimumZoom, duration) => controllerRef.current?.flyToPoint(coordinates, minimumZoom, duration),
  }), []);

  useEffect(() => {
    const svg = svgRef.current;
    const tileGroup = tileGroupRef.current;
    const group = groupRef.current;
    if (svg === null || tileGroup === null || group === null) {
      return;
    }

    function updateTiles(view: View) {
      const tileZoom = Math.max(0, Math.min(19, Math.round(WORLD_ZOOM + Math.log2(view.zoom))));
      const current = visibleTiles(view, tileZoom);
      const signature = tileSignature(current);
      const old = tileSetRef.current;
      if (signature === old.signature) {
        return;
      }
      let previous = previousTiles(old, tileZoom, loadedRef.current);
      previous = tilesStillVisible(previous, view);
      if (allTilesLoaded(current, loadedRef.current)) {
        previous = [];
      }
      const next = { signature, current, previous };
      tileSetRef.current = next;
      loadedRef.current = retainedLoadedKeys([...current, ...previous], loadedRef.current);
      setTileSet(next);
    }

    // Telling the parent in the same call, not from an effect after the render, lets React draw both
    // with the new scale in one render. Otherwise each zoom step rendered twice, and the first render
    // drew the parent's trip lines with the old step's spacing.
    function zoomStepChanged(step: number) {
      setZoomStepNumber(step);
      onScaleChangeRef.current?.(stepScale(step));
    }

    const controller = createMapController({
      svg,
      cameraGroups: [tileGroup, group],
      onZoomStep: zoomStepChanged,
      insets: insetsRef.current,
      onView: updateTiles,
      onClear: () => onClearRef.current?.(),
    });
    controllerRef.current = controller;
    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
  }, []);

  // Reads only refs, so one function serves every render and TileImages' memo holds.
  const tileLoaded = useCallback((key: string) => {
    loadedRef.current.add(key);
    const current = tileSetRef.current;
    if (current.previous.length === 0) {
      return;
    }
    if (!allTilesLoaded(current.current, loadedRef.current)) {
      return;
    }
    const next = { ...current, previous: [] };
    tileSetRef.current = next;
    setTileSet(next);
  }, []);

  let scale: number | null = null;
  if (zoomStepNumber !== null) {
    scale = stepScale(zoomStepNumber);
  }
  let overlay: ReactNode = null;
  if (typeof children !== "function") {
    overlay = children;
  } else if (scale !== null) {
    overlay = children(scale);
  }

  return <div className="map-view">
    <svg ref={svgRef} className="map-view__canvas" aria-label="New York City street map" role="group">
      {/* The filter sits outside the camera scale on purpose. Safari and Firefox size a filter's
          buffer in the filtered group's own units and cap it; inside the camera those units are
          screen pixels divided by the zoom, so a zoomed-out map drew only a top-left corner. */}
      <g className="map-view__tiles" pointerEvents="none" style={{ filter: TILE_FILTER }}>
        <g ref={tileGroupRef}>
          <g><TileImages tiles={tileSet.previous} /></g>
          <g><TileImages tiles={tileSet.current} onLoad={tileLoaded} /></g>
        </g>
      </g>
      <g ref={groupRef}>
        <g>{overlay}</g>
      </g>
    </svg>
    <div className="map-view__bottom">
      <div className="map-view__bottom-left">
        <div className="map-view__controls" aria-label="Map controls">
          <button
            type="button"
            className="map-view__control-btn map-view__control-btn--glyph"
            aria-label="Zoom in"
            onClick={() => controllerRef.current?.zoomBy(1.6)}
          >
            +
          </button>
          <button
            type="button"
            className="map-view__control-btn map-view__control-btn--glyph"
            aria-label="Zoom out"
            onClick={() => controllerRef.current?.zoomBy(1 / 1.6)}
          >
            −
          </button>
          <button
            type="button"
            className="map-view__control-btn map-view__control-btn--fit"
            onClick={() => controllerRef.current?.flyToBounds(CITY_BOUNDS)}
          >
            Fit
          </button>
        </div>
        {statusSlot}
      </div>
      <div className="map-view__credit">
        <span>Data from MTA's API</span>
        <span>
          <span className="map-view__credit-full">Map via </span>
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
        </span>
        <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">
          <span className="map-view__credit-full">Report a map error</span>
          <span className="map-view__credit-short">Fix map</span>
        </a>
      </div>
    </div>
  </div>;
}
