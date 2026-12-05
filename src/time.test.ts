import assert from "node:assert/strict";
import { test } from "node:test";
import type { Status } from "./api/types.ts";
import {
  computeFeedFreshness,
  formatClockTime,
  formatFeedAge,
  formatMinutesAway,
  minutesUntil,
  pollProgress,
  trainsAgeSeconds,
  trainsAreStale,
} from "./time.ts";

test("formatClockTime formats 12-hour times in New York time with AM and PM", () => {
  // December is EST (UTC-5).
  assert.equal(formatClockTime(new Date("2026-12-04T13:41:00Z")), "8:41 AM");
  assert.equal(formatClockTime(new Date("2026-12-04T17:05:00Z")), "12:05 PM");
  assert.equal(formatClockTime(new Date("2026-12-04T05:00:00Z")), "12:00 AM");
  assert.equal(formatClockTime(new Date("2026-12-05T00:15:00Z")), "7:15 PM");
});

test("formatClockTime keeps formatters separate for each time zone", () => {
  const date = new Date("2026-12-04T13:41:00Z");
  assert.equal(formatClockTime(date, "UTC"), "1:41 PM");
  assert.equal(formatClockTime(date), "8:41 AM");
  assert.equal(formatClockTime(date, "Asia/Tokyo"), "10:41 PM");
  assert.equal(formatClockTime(date, "UTC"), "1:41 PM");
});

test("minutesUntil rounds to nearest minute and clamps past times to zero", () => {
  const nowMs = Date.parse("2026-12-04T13:41:00Z");
  assert.equal(minutesUntil("2026-12-04T13:40:40Z", nowMs), 0);
  assert.equal(minutesUntil("2026-12-04T13:41:20Z", nowMs), 0);
  assert.equal(minutesUntil("2026-12-04T13:41:45Z", nowMs), 1);
  assert.equal(minutesUntil("2026-12-04T13:49:10Z", nowMs), 8);
});

test("formatMinutesAway prints Now at zero and minutes above zero", () => {
  assert.equal(formatMinutesAway(0), "Now");
  assert.equal(formatMinutesAway(1), "1 min");
  assert.equal(formatMinutesAway(12), "12 min");
});

test("formatFeedAge formats seconds, minutes, and hours", () => {
  assert.equal(formatFeedAge(13.4), "13s");
  assert.equal(formatFeedAge(60), "1 min");
  assert.equal(formatFeedAge(185), "3 min");
  assert.equal(formatFeedAge(7200), "2 hr");
});

test("computeFeedFreshness marks live status fresh and advances age between polls", () => {
  const status: Status = {
    serverTime: "2026-12-04T13:41:00Z",
    dataMayBeStale: false,
    feeds: [
      { feed: "ACE", feedTimestamp: "2026-12-04T13:40:48Z", ageSeconds: 12, stale: false },
      { feed: "L", feedTimestamp: "2026-12-04T13:40:53Z", ageSeconds: 7, stale: false },
    ],
  };
  const fetchedAtMs = Date.parse("2026-12-04T13:41:00Z");
  const fiveSecondsLater = fetchedAtMs + 5_000;

  const freshness = computeFeedFreshness(status, fetchedAtMs, fiveSecondsLater);
  assert.equal(freshness.isStale, false);
  assert.equal(freshness.newestAgeSeconds, 12);
  assert.equal(freshness.staleAgeSeconds, null);
});

test("computeFeedFreshness marks stale when newest feed passes 60 seconds", () => {
  const status: Status = {
    serverTime: "2026-12-04T13:41:00Z",
    dataMayBeStale: false,
    feeds: [
      { feed: "L", feedTimestamp: "2026-12-04T13:39:50Z", ageSeconds: 70, stale: false },
    ],
  };
  const fetchedAtMs = Date.parse("2026-12-04T13:41:00Z");

  const freshness = computeFeedFreshness(status, fetchedAtMs, fetchedAtMs);
  assert.equal(freshness.isStale, true);
  assert.equal(freshness.newestAgeSeconds, 70);
  assert.equal(freshness.staleAgeSeconds, 70);
});

test("computeFeedFreshness marks stale when dataMayBeStale is true even if one feed is fresh", () => {
  const status: Status = {
    serverTime: "2026-12-04T13:41:00Z",
    dataMayBeStale: true,
    feeds: [
      { feed: "L", feedTimestamp: "2026-12-04T13:40:50Z", ageSeconds: 10, stale: false },
      { feed: "ACE", feedTimestamp: "2026-12-04T13:38:00Z", ageSeconds: 180, stale: true },
    ],
  };
  const fetchedAtMs = Date.parse("2026-12-04T13:41:00Z");

  const freshness = computeFeedFreshness(status, fetchedAtMs, fetchedAtMs);
  assert.equal(freshness.isStale, true);
  assert.equal(freshness.newestAgeSeconds, 10);
  assert.equal(freshness.staleAgeSeconds, 180);
});

test("pollProgress stays between 0 and 1 over the poll interval", () => {
  assert.equal(pollProgress(null, 1000, 15_000), 0);
  assert.equal(pollProgress(1000, 1000, 15_000), 0);
  assert.equal(pollProgress(1000, 8500, 15_000), 0.5);
  assert.equal(pollProgress(1000, 20_000, 15_000), 1);
});

test("trainsAreStale turns true a minute after the last load, or after the page opened if none worked", () => {
  const openedAtMs = Date.parse("2026-12-05T11:59:00Z");
  const loadedAtMs = Date.parse("2026-12-05T12:00:00Z");
  assert.equal(trainsAreStale(null, openedAtMs, openedAtMs + 30_000), false);
  assert.equal(trainsAreStale(null, openedAtMs, openedAtMs + 61_000), true);
  assert.equal(trainsAreStale(loadedAtMs, openedAtMs, loadedAtMs + 60_000), false);
  assert.equal(trainsAreStale(loadedAtMs, openedAtMs, loadedAtMs + 61_000), true);
  assert.equal(trainsAgeSeconds(loadedAtMs, loadedAtMs + 90_000), 90);
});
