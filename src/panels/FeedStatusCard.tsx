import { useCallback, useId, useRef, useState } from "react";
import type { Status } from "../api/types.ts";
import {
  STALE_AFTER_SECONDS,
  computeFeedFreshness,
  formatClockTime,
  formatFeedAge,
  pollProgress,
  trainsAgeSeconds,
} from "../time.ts";
import { HelpPanel } from "./HelpPanel.tsx";
import "./FeedStatusCard.css";

const RING_RADIUS = 7;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type FeedStatusCardProps = {
  status: Status | null;
  statusFetchedAtMs: number | null;
  statusError: string | null;
  trainsFetchedAtMs: number | null;
  trainsStale: boolean;
  nowMs: number;
};

export function FeedStatusCard({
  status,
  statusFetchedAtMs,
  statusError,
  trainsFetchedAtMs,
  trainsStale,
  nowMs,
}: FeedStatusCardProps) {
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const helpPanelId = useId();

  const handleCloseHelp = useCallback(() => {
    setIsHelpOpen(false);
    helpButtonRef.current?.focus();
  }, []);

  function handleToggleHelp() {
    if (isHelpOpen) {
      handleCloseHelp();
    } else {
      setIsHelpOpen(true);
    }
  }

  let freshness = null;
  if (status !== null && statusFetchedAtMs !== null) {
    freshness = computeFeedFreshness(status, statusFetchedAtMs, nowMs);
  }

  const isUnreachable = statusError !== null;
  const feedsAreStale = freshness !== null && freshness.isStale;
  const isStale = feedsAreStale || trainsStale;
  const isWarning = isUnreachable || isStale;

  let progress = 0;
  if (isUnreachable) {
    progress = 1;
  } else if (status !== null) {
    progress = pollProgress(statusFetchedAtMs, nowMs);
  }
  const strokeOffset = RING_CIRCUMFERENCE * (1 - progress);
  const clockTime = formatClockTime(new Date(nowMs));

  let staleDetail = "";
  const trainsAge = trainsAgeSeconds(trainsFetchedAtMs, nowMs);
  if (!feedsAreStale && trainsStale) {
    if (trainsAge === null) {
      staleDetail = "Trains haven't loaded yet.";
    } else {
      staleDetail = `Trains last updated ${formatFeedAge(trainsAge)} ago.`;
    }
  }
  if (freshness !== null && feedsAreStale) {
    if (
      freshness.newestAgeSeconds !== null &&
      freshness.newestAgeSeconds > STALE_AFTER_SECONDS &&
      freshness.staleAgeSeconds !== null
    ) {
      staleDetail = `Last update ${formatFeedAge(freshness.staleAgeSeconds)} ago.`;
    } else if (freshness.staleAgeSeconds !== null) {
      staleDetail = `Some lines last updated ${formatFeedAge(freshness.staleAgeSeconds)} ago.`;
    } else {
      staleDetail = "No live feed received yet.";
    }
  }

  let clockClassName = "feed-status__clock";
  if (isWarning) {
    clockClassName = `${clockClassName} feed-status__clock--amber`;
  }

  let ringClassName = "feed-status__ring-progress";
  if (isWarning) {
    ringClassName = `${ringClassName} feed-status__ring-progress--amber`;
  }

  return (
    <div className="feed-status-stack">
      {isUnreachable && (
        <div className="feed-status__note" role="alert">
          <div className="feed-status__banner">
            <p className="feed-status__banner-title">Server cannot be reached</p>
            <p className="feed-status__banner-body">
              Check that the backend is running on port 8080, or wait for the next retry.
            </p>
          </div>
        </div>
      )}

      {!isUnreachable && isStale && (
        <div className="feed-status__note" role="status">
          <div className="feed-status__banner">
            <p className="feed-status__banner-title">Times may not be live</p>
            <p className="feed-status__banner-body">{staleDetail}</p>
          </div>
        </div>
      )}

      <div className="feed-status">
        <div className={clockClassName}>
          <svg
            className="feed-status__ring"
            width="18"
            height="18"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <circle
              className="feed-status__ring-track"
              cx="10"
              cy="10"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="2.6"
            />
            <circle
              className={ringClassName}
              cx="10"
              cy="10"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="2.6"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeOffset}
              strokeLinecap="round"
              transform="rotate(-90 10 10)"
            />
          </svg>
          <span className="feed-status__time">{clockTime}</span>
        </div>

        <span className="feed-status__divider" aria-hidden="true" />

        <button
          ref={helpButtonRef}
          type="button"
          className="feed-status__help-btn"
          aria-label="How this map works"
          aria-expanded={isHelpOpen}
          aria-controls={helpPanelId}
          onClick={handleToggleHelp}
        >
          ?
        </button>
      </div>

      {isHelpOpen && (
        <HelpPanel
          id={helpPanelId}
          anchorRef={helpButtonRef}
          onClose={handleCloseHelp}
        />
      )}
    </div>
  );
}
