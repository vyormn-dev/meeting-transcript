import test from "node:test";
import assert from "node:assert/strict";
import {
  driveWatchCalendarEventId,
  isRecentDriveFile,
  parseMeetTranscriptTitle,
} from "./aiwp-intake.mjs";

test("parseMeetTranscriptTitle strips the Meet date and Transcript suffix", () => {
  assert.equal(
    parseMeetTranscriptTitle("Test Client Meeting - 2026/12/19 02:33 PKT - Transcript"),
    "Test Client Meeting",
  );
  assert.equal(parseMeetTranscriptTitle("Notes"), null);
});

test("isRecentDriveFile keeps docs inside the lookback window", () => {
  const now = Date.parse("2026-12-19T02:50:00+05:00");
  const fresh = { createdTime: "2026-12-18T21:40:00.188Z" };
  const old = { createdTime: "2026-12-18T14:34:02.816Z" };
  assert.equal(isRecentDriveFile(fresh, 180, now), true);
  assert.equal(isRecentDriveFile(old, 180, now), false);
});

test("drive watch ingests a reused Meet link and skips docs already saved", () => {
  assert.deepEqual(
    driveWatchCalendarEventId({
      calendarEventId: "event-1",
      sourceDocumentId: "doc-new",
      alreadySaved: false,
      meetingReady: true,
      savedThisTick: false,
    }),
    { ingest: true, calendarEventId: "event-1:doc-new", reason: "rejoin" },
  );
  assert.deepEqual(
    driveWatchCalendarEventId({
      calendarEventId: "event-1",
      sourceDocumentId: "doc-old",
      alreadySaved: true,
      meetingReady: true,
      savedThisTick: false,
    }),
    { ingest: false, reason: "already_saved" },
  );
  assert.deepEqual(
    driveWatchCalendarEventId({
      calendarEventId: "event-1",
      sourceDocumentId: "doc-new",
      alreadySaved: false,
      meetingReady: false,
      savedThisTick: true,
    }),
    { ingest: false, reason: "saved_this_tick" },
  );
});
