import type { Status } from "../api/types.ts";
import { STALE_AFTER_SECONDS, computeFeedFreshness, formatFeedAge, pollProgress } from "../time.ts";
import "./FeedStatusCard.css";

const RING_RADIUS = 7;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type FeedStatusCardProps = {
  status: Status | null;
  statusFetchedAtMs: number | null;
  statusError: string | null;
  nowMs: number;
};

export function FeedStatusCard({
  status,
  statusFetchedAtMs,
  statusError,
  nowMs,
}: FeedStatusCardProps) {
  let freshness = null;
  if (status !== null && statusFetchedAtMs !== null) {
    freshness = computeFeedFreshness(status, statusFetchedAtMs, nowMs);
  }

  const isUnreachable = statusError !== null;
  const isStale = freshness !== null && freshness.isStale;
  const isWarning = isUnreachable || isStale;

  let progress = pollProgress(statusFetchedAtMs, nowMs);
  if (isUnreachable) {
    progress = 1;
  }
  const strokeOffset = RING_CIRCUMFERENCE * (1 - progress);

  let updatedText = "Connecting...";
  if (isUnreachable) {
    updatedText = "Server unreachable";
  } else if (freshness !== null && freshness.newestAgeSeconds === null) {
    updatedText = "Waiting for live feed";
  } else if (statusFetchedAtMs !== null) {
    // Time since our last check, not MTA's data age, so the text resets with the ring.
    // MTA's data age still drives the stale warning below.
    const secondsSinceCheck = (nowMs - statusFetchedAtMs) / 1000;
    updatedText = `Checked ${formatFeedAge(secondsSinceCheck)} ago`;
  }

  let staleDetail = "";
  if (freshness !== null && isStale) {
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

  let cardClassName = "feed-status";
  if (isWarning) {
    cardClassName = `${cardClassName} feed-status--amber`;
  }

  let ringClassName = "feed-status__ring-progress";
  if (isWarning) {
    ringClassName = `${ringClassName} feed-status__ring-progress--amber`;
  }

  return (
    <div className={cardClassName}>
      {isUnreachable && (
        <div className="feed-status__banner" role="alert">
          <p className="feed-status__banner-title">Server cannot be reached</p>
          <p className="feed-status__banner-body">
            Check that the backend is running on port 8080, or wait for the next retry.
          </p>
        </div>
      )}

      {!isUnreachable && isStale && (
        <div className="feed-status__banner" role="status">
          <p className="feed-status__banner-title">Times may not be live</p>
          <p className="feed-status__banner-body">{staleDetail}</p>
        </div>
      )}

      <div className="feed-status__row">
        <span className="feed-status__feed">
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
          <span className="feed-status__updated">{updatedText}</span>
        </span>
      </div>
    </div>
  );
}
