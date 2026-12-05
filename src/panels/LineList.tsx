import { compareLineOrder } from "../lineColors.ts";
import { LineMark } from "./LineMark.tsx";
import { collapseExpressRows, isCollapsedLineFocused } from "./lineSummary.ts";
import type { LineRowSummary } from "./lineSummary.ts";
import "./LineList.css";

type LineListProps = {
  rows: LineRowSummary[];
  loading: boolean;
  error: string | null;
  focusedRouteId: string | null;
  onHoverLine: (routeId: string | null) => void;
  onFocusLine: (routeId: string | null) => void;
};

// Every line, always one tap away, as a grid of line marks. Express variants (6X, 7X, FX) fold into
// their local line. A line's ends and how often it runs show in its line sheet once focused.
export function LineList({
  rows,
  loading,
  error,
  focusedRouteId,
  onHoverLine,
  onFocusLine,
}: LineListProps) {
  if (error !== null && rows.length === 0) {
    return <p className="line-list line-list__message">{error}</p>;
  }
  if (loading && rows.length === 0) {
    return <p className="line-list line-list__message">Loading lines...</p>;
  }

  const items = collapseExpressRows(rows);
  items.sort((first, second) => compareLineOrder(first.routeId, second.routeId));

  // The three shuttles all read "S", so each button names its ends on hover.
  const endpointsByRouteId = new Map<string, string>();
  for (const row of rows) {
    endpointsByRouteId.set(row.routeId, row.endpoints);
  }

  return (
    <nav className="line-list" aria-label="Subway lines">
      {items.map((item) => {
        const isFocused = isCollapsedLineFocused(item, focusedRouteId);
        let buttonClass = "line-list__line";
        if (isFocused) {
          buttonClass = `${buttonClass} line-list__line--focused`;
        }
        const nextFocus = isFocused ? null : item.routeId;

        return (
          <button
            key={item.routeId}
            type="button"
            className={buttonClass}
            aria-pressed={isFocused}
            title={endpointsByRouteId.get(item.routeId)}
            onMouseEnter={() => onHoverLine(item.routeId)}
            onMouseLeave={() => onHoverLine(null)}
            onClick={() => onFocusLine(nextFocus)}
          >
            <LineMark routeId={item.routeId} size="medium" />
          </button>
        );
      })}
    </nav>
  );
}
