import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  addMinutesToEasyDateTime,
  bufferedRangesOverlap,
  compactDate,
  expandCompactDate,
  formatSlotRangeWithDayHint,
  formatSlotRange,
  minutesBetweenTimes,
  normalizeAvailabilityTimes,
} from "../src/datetime.js";

test("adds days to ISO dates", () => {
  assert.equal(addDays("2026-06-04", 1), "2026-06-05");
});

test("compacts and expands dates", () => {
  assert.equal(compactDate("2026-06-04"), "20260604");
  assert.equal(expandCompactDate("20260604"), "2026-06-04");
});

test("adds minutes to local Easy!Appointments datetime strings", () => {
  assert.equal(addMinutesToEasyDateTime("2026-06-04", "16:20", 40), "2026-06-04 17:00:00");
});

test("formats appointment slot range", () => {
  assert.equal(formatSlotRange("2026-06-04", "16:20", 40), "16:20-17:00");
});

test("formats overnight fixed slot range", () => {
  assert.equal(minutesBetweenTimes("23:00", "08:00"), 540);
  assert.equal(
    formatSlotRangeWithDayHint("2026-06-04", "23:00", 540),
    "23:00-次日08:00",
  );
});

test("normalizes availability payload", () => {
  assert.deepEqual(normalizeAvailabilityTimes(["9:30", "13:00", { start: "14:05" }]), [
    "09:30",
    "13:00",
    "14:05",
  ]);
});

test("detects cross-service buffer overlaps", () => {
  assert.equal(
    bufferedRangesOverlap({
      candidateStart: "2026-06-04 10:40:00",
      candidateEnd: "2026-06-04 11:20:00",
      candidateBufferAfterMinutes: 15,
      existingStart: "2026-06-04 10:00:00",
      existingEnd: "2026-06-04 10:40:00",
      existingBufferAfterMinutes: 15,
    }),
    true,
  );

  assert.equal(
    bufferedRangesOverlap({
      candidateStart: "2026-06-04 10:55:00",
      candidateEnd: "2026-06-04 11:35:00",
      candidateBufferAfterMinutes: 15,
      existingStart: "2026-06-04 10:00:00",
      existingEnd: "2026-06-04 10:40:00",
      existingBufferAfterMinutes: 15,
    }),
    false,
  );
});
