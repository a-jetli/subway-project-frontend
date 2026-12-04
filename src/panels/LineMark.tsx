import { lineColor, lineLabel } from "../lineColors.ts";
import "./LineMark.css";

export type LineMarkSize = "small" | "medium" | "large";

type LineMarkProps = {
  routeId: string;
  size?: LineMarkSize;
};

export function LineMark({ routeId, size = "medium" }: LineMarkProps) {
  const label = lineLabel(routeId);
  const color = lineColor(routeId);
  const isWide = label.length >= 3;

  let className = `line-mark line-mark--${size}`;
  if (isWide) {
    className = `${className} line-mark--wide`;
  }

  return (
    <span className={className} style={{ color }} aria-label={`Line ${label}`}>
      {label}
    </span>
  );
}
