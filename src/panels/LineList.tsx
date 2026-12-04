import { LineMark } from "./LineMark.tsx";
import { collapseExpressRows, isCollapsedLineFocused } from "./lineSummary.ts";
import type { LineRowSummary } from "./lineSummary.ts";
import "./LineList.css";

type LineListProps = {
  rows: LineRowSummary[];
  loading: boolean;
  error: string | null;
  focusedRouteId: string | null;
  isOpen: boolean;
  onToggleOpen: () => void;
  onHoverLine: (routeId: string | null) => void;
  onFocusLine: (routeId: string | null) => void;
};

export function LineList({
  rows,
  loading,
  error,
  focusedRouteId,
  isOpen,
  onToggleOpen,
  onHoverLine,
  onFocusLine,
}: LineListProps) {
  const collapsedItems = collapseExpressRows(rows);

  let sectionClass = "line-list";
  if (isOpen) {
    sectionClass = `${sectionClass} line-list--open`;
  }

  let chevronClass = "line-list__chevron";
  if (isOpen) {
    chevronClass = `${chevronClass} line-list__chevron--open`;
  }

  let bodyContent = null;
  if (error !== null && rows.length === 0) {
    bodyContent = <p className="line-list__message">{error}</p>;
  } else if (loading && rows.length === 0) {
    bodyContent = <p className="line-list__message">Loading lines...</p>;
  } else {
    bodyContent = (
      <ul className="line-list__items">
        {rows.map((row) => {
          const isFocused = focusedRouteId === row.routeId;
          let rowClass = "line-list__row";
          if (isFocused) {
            rowClass = `${rowClass} line-list__row--focused`;
          }
          const nextFocus = isFocused ? null : row.routeId;

          return (
            <li key={row.routeId} className="line-list__item">
              <button
                type="button"
                className={rowClass}
                aria-pressed={isFocused}
                onMouseEnter={() => onHoverLine(row.routeId)}
                onMouseLeave={() => onHoverLine(null)}
                onClick={() => onFocusLine(nextFocus)}
              >
                <LineMark routeId={row.routeId} size="medium" />
                <span className="line-list__text">
                  <span className="line-list__endpoints">{row.endpoints}</span>
                  <span className="line-list__status">{row.statusText}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section className={sectionClass} aria-label="Subway lines">
      <button
        type="button"
        className="line-list__header"
        aria-expanded={isOpen}
        aria-controls="line-list-body"
        onClick={onToggleOpen}
      >
        <span className="line-list__heading">Lines</span>
        <svg
          className={chevronClass}
          width="16"
          height="16"
          viewBox="0 0 16 16"
          aria-hidden="true"
        >
          <path
            d="M3.5 6L8 10.5L12.5 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {!isOpen && collapsedItems.length > 0 && (
        <nav className="line-list__phone-strip" aria-label="Subway lines">
          {collapsedItems.map((item) => {
            const isFocused = isCollapsedLineFocused(item, focusedRouteId);
            let buttonClass = "line-list__phone-line";
            if (isFocused) {
              buttonClass = `${buttonClass} line-list__phone-line--focused`;
            }
            const nextFocus = isFocused ? null : item.routeId;

            return (
              <button
                key={item.routeId}
                type="button"
                className={buttonClass}
                aria-pressed={isFocused}
                onClick={() => onFocusLine(nextFocus)}
              >
                <LineMark routeId={item.routeId} size="medium" />
              </button>
            );
          })}
        </nav>
      )}

      {isOpen && (
        <div id="line-list-body" className="line-list__scroll">
          {bodyContent}
        </div>
      )}
    </section>
  );
}
