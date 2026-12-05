import { memo, useMemo } from "react";
import type { RouteSegment } from "../trips/tripRoute.ts";
import { mapSizes } from "./mapSizes.ts";
import { tripGeometry } from "./tripGeometry.ts";
import "./TripLayer.css";

type TripLayerProps = {
  routeKey: string;
  segments: RouteSegment[];
  scale: number;
};

export const TripLayer = memo(function TripLayer({ routeKey, segments, scale }: TripLayerProps) {
  const geometry = useMemo(() => tripGeometry(segments), [segments]);
  const sizes = mapSizes(scale, true);
  const lineWidth = (sizes.lineWidth + 2) / scale;
  const casingWidth = (sizes.casingWidth + 2) / scale;

  return <g className="trip-layer" key={routeKey} aria-hidden="true">
    {geometry.paths.map((segment, index) => {
      if (segment.kind === "walk") {
        return <path key={index} className="trip-layer__walk" d={segment.path}
          strokeWidth={3 / scale} strokeDasharray={`0 ${8 / scale}`} />;
      }
      return <g key={index}>
        <path className="trip-layer__casing" d={segment.path} pathLength={1} strokeWidth={casingWidth} />
        <path className="trip-layer__ride" d={segment.path} pathLength={1} strokeWidth={lineWidth} />
      </g>;
    })}
    {geometry.rideEndpoints.map((point, index) => <circle key={index}
      className="trip-layer__stop" cx={point.x} cy={point.y}
      r={lineWidth * 0.7} strokeWidth={2 / scale} />)}
  </g>;
});
