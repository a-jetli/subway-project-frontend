import { compareLineOrder, lineColor, lineLabel } from "../lineColors.ts";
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

type LineMarksProps = {
  routeIds: string[];
  size?: LineMarkSize;
};

// Several lines in a row, like a station's transfers. Lines of one trunk (one color) sit tight
// together, with a wider gap between trunks, so "4 5 6 N W" reads as two chunks: 456 and NW.
export function LineMarks({ routeIds, size = "small" }: LineMarksProps) {
  const ordered = [...routeIds];
  ordered.sort(compareLineOrder);

  const groups: string[][] = [];
  let currentColor = "";
  for (const routeId of ordered) {
    const color = lineColor(routeId);
    if (color !== currentColor) {
      groups.push([]);
      currentColor = color;
    }
    groups[groups.length - 1].push(routeId);
  }

  return (
    <span className="line-marks">
      {groups.map((group) => (
        <span key={group.join("")} className="line-marks__group">
          {group.map((routeId) => <LineMark key={routeId} routeId={routeId} size={size} />)}
        </span>
      ))}
    </span>
  );
}
