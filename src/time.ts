import type { Status } from "./api/types.ts";

export const NYC_TIME_ZONE = "America/New_York";
export const POLL_INTERVAL_MS = 15_000;
export const STALE_AFTER_SECONDS = 60;

export type FeedFreshness = {
  isStale: boolean;
  newestAgeSeconds: number | null;
  staleAgeSeconds: number | null;
};

export function formatClockTime(date: Date, timeZone: string = NYC_TIME_ZONE): string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const parts = formatter.formatToParts(date);

  let hour = "";
  let minute = "";
  let dayPeriod = "";
  for (const part of parts) {
    if (part.type === "hour") {
      hour = part.value;
    } else if (part.type === "minute") {
      minute = part.value;
    } else if (part.type === "dayPeriod") {
      dayPeriod = part.value.toUpperCase();
    }
  }

  return `${hour}:${minute} ${dayPeriod}`;
}

export function minutesUntil(targetIso: string, nowMs: number): number {
  const targetMs = Date.parse(targetIso);
  if (!Number.isFinite(targetMs)) {
    return 0;
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return 0;
  }
  return Math.round(diffMs / 60_000);
}

export function formatMinutesAway(minutes: number): string {
  if (minutes <= 0) {
    return "Now";
  }
  return `${minutes} min`;
}

export function formatFeedAge(ageSeconds: number): string {
  const clampedSeconds = Math.max(0, Math.round(ageSeconds));
  if (clampedSeconds < 60) {
    return `${clampedSeconds}s`;
  }
  const wholeMinutes = Math.floor(clampedSeconds / 60);
  if (wholeMinutes < 60) {
    return `${wholeMinutes} min`;
  }
  const wholeHours = Math.floor(wholeMinutes / 60);
  return `${wholeHours} hr`;
}

function readFeedAgeSeconds(
  ageSeconds: number | null,
  feedTimestamp: string | null,
  serverTimeMs: number,
): number | null {
  if (ageSeconds !== null) {
    return Math.max(0, ageSeconds);
  }
  if (feedTimestamp !== null && Number.isFinite(serverTimeMs)) {
    const feedMs = Date.parse(feedTimestamp);
    if (Number.isFinite(feedMs)) {
      return Math.max(0, (serverTimeMs - feedMs) / 1000);
    }
  }
  return null;
}

export function computeFeedFreshness(
  status: Status,
  fetchedAtMs: number,
  nowMs: number,
): FeedFreshness {
  const elapsedSeconds = Math.max(0, (nowMs - fetchedAtMs) / 1000);
  const serverTimeMs = Date.parse(status.serverTime);

  let newestBaseAge: number | null = null;
  let oldestStaleBaseAge: number | null = null;

  for (const feed of status.feeds) {
    const baseAge = readFeedAgeSeconds(feed.ageSeconds, feed.feedTimestamp, serverTimeMs);
    if (baseAge === null) {
      continue;
    }
    if (newestBaseAge === null || baseAge < newestBaseAge) {
      newestBaseAge = baseAge;
    }
    if (feed.stale && (oldestStaleBaseAge === null || baseAge > oldestStaleBaseAge)) {
      oldestStaleBaseAge = baseAge;
    }
  }

  let newestAgeSeconds: number | null = null;
  if (newestBaseAge !== null) {
    newestAgeSeconds = Math.max(0, newestBaseAge + elapsedSeconds);
  }

  const newestIsTooOld = newestAgeSeconds === null || newestAgeSeconds > STALE_AFTER_SECONDS;
  const isStale = status.dataMayBeStale || newestIsTooOld;

  let staleAgeSeconds: number | null = null;
  if (isStale) {
    if (newestAgeSeconds !== null && newestAgeSeconds > STALE_AFTER_SECONDS) {
      staleAgeSeconds = newestAgeSeconds;
    } else if (oldestStaleBaseAge !== null) {
      staleAgeSeconds = Math.max(0, oldestStaleBaseAge + elapsedSeconds);
    } else {
      staleAgeSeconds = newestAgeSeconds;
    }
  }

  return {
    isStale,
    newestAgeSeconds,
    staleAgeSeconds,
  };
}

export function pollProgress(
  lastPollAtMs: number | null,
  nowMs: number,
  intervalMs: number = POLL_INTERVAL_MS,
): number {
  if (lastPollAtMs === null || intervalMs <= 0) {
    return 0;
  }
  const ratio = (nowMs - lastPollAtMs) / intervalMs;
  if (ratio < 0) {
    return 0;
  }
  if (ratio > 1) {
    return 1;
  }
  return ratio;
}
