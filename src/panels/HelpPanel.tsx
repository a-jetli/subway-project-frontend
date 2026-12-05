import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, RefObject } from "react";
import { createPortal } from "react-dom";
import "./HelpPanel.css";

const PHONE_BREAKPOINT = 700;
const PANEL_GAP = 10;
const DESKTOP_INSET = 12;
const PHONE_INSET = 10;
const MIN_PANEL_HEIGHT = 160;
const PHONE_MAX_HEIGHT_RATIO = 0.7;

type PanelPosition = {
  bottom: number;
  left: number;
  right: number | null;
  maxHeight: number;
};

type HelpPanelProps = {
  id: string;
  anchorRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
};

function computePanelPosition(anchor: HTMLButtonElement | null): PanelPosition {
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const isPhone = viewportWidth < PHONE_BREAKPOINT;

  let bottom = isPhone ? 68 : 74;
  let left = isPhone ? PHONE_INSET : DESKTOP_INSET;

  if (anchor !== null) {
    const buttonRect = anchor.getBoundingClientRect();
    bottom = Math.max(PANEL_GAP, Math.round(viewportHeight - buttonRect.top + PANEL_GAP));

    if (!isPhone) {
      const bottomLeftRow = anchor.closest(".map-view__bottom-left");
      if (bottomLeftRow !== null) {
        left = Math.max(DESKTOP_INSET, Math.round(bottomLeftRow.getBoundingClientRect().left));
      }
    }
  }

  const topMargin = isPhone ? PHONE_INSET : DESKTOP_INSET;
  const availableHeight = Math.max(MIN_PANEL_HEIGHT, viewportHeight - bottom - topMargin);
  let maxHeight = availableHeight;
  if (isPhone) {
    maxHeight = Math.min(availableHeight, Math.round(viewportHeight * PHONE_MAX_HEIGHT_RATIO));
  }

  return {
    bottom,
    left,
    right: isPhone ? PHONE_INSET : null,
    maxHeight,
  };
}

export function HelpPanel({ id, anchorRef, onClose }: HelpPanelProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [position, setPosition] = useState<PanelPosition>(() =>
    computePanelPosition(anchorRef.current),
  );

  useLayoutEffect(() => {
    function updatePosition() {
      setPosition(computePanelPosition(anchorRef.current));
    }

    updatePosition();
    window.addEventListener("resize", updatePosition);
    return () => {
      window.removeEventListener("resize", updatePosition);
    };
  }, [anchorRef]);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    // Capture phase so Escape closes this panel before the map controller clears focus underneath.
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      const clickedInsidePanel = panelRef.current !== null && panelRef.current.contains(target);
      const clickedAnchor = anchorRef.current !== null && anchorRef.current.contains(target);
      if (clickedInsidePanel || clickedAnchor) {
        return;
      }
      onCloseRef.current();
    }

    window.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("pointerdown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("pointerdown", handlePointerDown);
    };
  }, [anchorRef]);

  const panelStyle: CSSProperties = {
    bottom: `${position.bottom}px`,
    left: `${position.left}px`,
    maxHeight: `${position.maxHeight}px`,
  };
  if (position.right !== null) {
    panelStyle.right = `${position.right}px`;
  }

  return createPortal(
    <div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="help-panel"
      style={panelStyle}
    >
      <div className="help-panel__header">
        <h2 id={titleId} className="help-panel__title">How this map works</h2>
        <button
          type="button"
          className="help-panel__close"
          aria-label="Close help"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="help-panel__body">
        <section className="help-panel__section">
          <h3 className="help-panel__heading">Lines and trains</h3>
          <p className="help-panel__text">
            The colored lines are subway lines. Train markers move along them, and their spot
            between two stations is an estimate from the live feed. A hollow marker means no live
            update from that train recently, or a timetable trip with no train assigned yet.
          </p>
        </section>

        <section className="help-panel__section">
          <h3 className="help-panel__heading">Exploring the map</h3>
          <ul className="help-panel__list">
            <li>Tap a station to see its next trains.</li>
            <li>Tap a line on the map or in the Lines list to see its trains and stops.</li>
            <li>Tap a train for what we know about it.</li>
            <li>Tap empty map or press Escape to close.</li>
          </ul>
        </section>

        <section className="help-panel__section">
          <h3 className="help-panel__heading">Search and trip planning</h3>
          <p className="help-panel__text">
            Search a station name, or type a place or address and press Enter. Pick a place, then
            Route, to plan a trip there from a station or another place. Trip times come from the
            planned timetable, not live trains.
          </p>
        </section>

        <section className="help-panel__section">
          <h3 className="help-panel__heading">Live feed ring</h3>
          <p className="help-panel__text">
            The ring fills every 15 seconds as the app checks MTA's live feeds. It turns amber when
            the data is more than a minute old.
          </p>
        </section>
      </div>

      <p className="help-panel__footer">Data from MTA's API. Map © OpenStreetMap contributors.</p>
    </div>,
    document.body,
  );
}
