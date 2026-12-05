import type { RouteSegment } from "../trips/tripRoute.ts";
import { localPoint } from "./localCoordinates.ts";
import { geometryPath } from "./subwayGeometry.ts";
import { toWorld } from "./webMercator.ts";
import type { Point } from "./webMercator.ts";

export type TripPath = {
  kind: RouteSegment["kind"];
  path: string;
};

export type TripGeometry = {
  paths: TripPath[];
  rideEndpoints: Point[];
};

export function tripGeometry(segments: RouteSegment[]): TripGeometry {
  const paths: TripPath[] = [];
  const rideEndpoints: Point[] = [];
  for (const segment of segments) {
    if (segment.points.length < 2) {
      continue;
    }
    const points: Point[] = [];
    for (const coordinates of segment.points) {
      const point = localPoint(toWorld(coordinates));
      points.push(point);
    }
    paths.push({ kind: segment.kind, path: geometryPath([{ points }]) });
    if (segment.kind === "ride") {
      rideEndpoints.push(points[0], points[points.length - 1]);
    }
  }
  return { paths, rideEndpoints };
}
