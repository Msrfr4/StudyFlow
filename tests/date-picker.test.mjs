import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCalendarGrid, dateKeyFromParts, defaultDueDateKey, isBeforeDateKey,
  parseDateKey, shiftMonth, todayDateKey,
} from "../src/engine/date-picker.js";
import {
  FOCUS_DURATION_PRESETS, isPresetDurationMinutes, validateCustomDurationMinutes,
} from "../src/engine/focus.js";

test("parseDateKey accepts real dates and rejects overflow/garbage", () => {
  assert.deepEqual(parseDateKey("2026-12-26"), { year: 2026, month: 12, day: 26 });
  assert.equal(parseDateKey("2026-02-31"), null);
  assert.equal(parseDateKey("2026-13-01"), null);
  assert.equal(parseDateKey(""), null);
  assert.equal(parseDateKey("26/12/2026"), null);
});

test("calendar grid is 42 Sunday-first cells covering the month", () => {
  const cells = buildCalendarGrid(2026, 12); // Dec 2026 starts on a Tuesday
  assert.equal(cells.length, 42);
  assert.equal(cells[0].dateKey, "2026-11-29"); // Sunday before Dec 1
  assert.equal(cells[0].inMonth, false);
  assert.equal(cells[2].dateKey, "2026-12-01");
  assert.equal(cells[2].inMonth, true);
  assert.equal(cells.filter(cell => cell.inMonth).length, 31);
  assert.equal(cells[41].dateKey, "2027-01-09");
});

test("calendar grid handles leap February", () => {
  const cells = buildCalendarGrid(2028, 2);
  assert.equal(cells.filter(cell => cell.inMonth).length, 29);
});

test("shiftMonth wraps across years", () => {
  assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth(2026, 1, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftMonth(2026, 6, 14), { year: 2027, month: 8 });
});

test("default due date is today at creation time, dynamically", () => {
  assert.equal(defaultDueDateKey(new Date(2026, 11, 26, 23, 59)), "2026-12-26");
  // Opened tomorrow, the default is tomorrow — never a fixed date.
  assert.equal(defaultDueDateKey(new Date(2026, 11, 27, 0, 1)), "2026-12-27");
  assert.equal(todayDateKey(new Date(2027, 0, 5)), "2027-01-05");
  assert.equal(dateKeyFromParts(2026, 1, 5), "2026-01-05");
});

test("isBeforeDateKey compares ISO keys and ignores invalid input", () => {
  assert.equal(isBeforeDateKey("2026-12-25", "2026-12-26"), true);
  assert.equal(isBeforeDateKey("2026-12-26", "2026-12-26"), false);
  assert.equal(isBeforeDateKey("2027-01-01", "2026-12-26"), false);
  assert.equal(isBeforeDateKey("", "2026-12-26"), false);
});

test("focus presets are 25 and 60; custom validation bounds 1-480", () => {
  assert.deepEqual(FOCUS_DURATION_PRESETS, [25, 60]);
  assert.equal(isPresetDurationMinutes(25), true);
  assert.equal(isPresetDurationMinutes(60), true);
  assert.equal(isPresetDurationMinutes(40), false);
  assert.deepEqual(validateCustomDurationMinutes("90"), { ok: true, minutes: 90 });
  assert.deepEqual(validateCustomDurationMinutes("1"), { ok: true, minutes: 1 });
  assert.deepEqual(validateCustomDurationMinutes("480"), { ok: true, minutes: 480 });
  assert.equal(validateCustomDurationMinutes("0").ok, false);
  assert.equal(validateCustomDurationMinutes("481").ok, false);
  assert.equal(validateCustomDurationMinutes("").ok, false);
  assert.equal(validateCustomDurationMinutes("abc").ok, false);
  assert.equal(validateCustomDurationMinutes("25.5").ok, false);
  assert.equal(validateCustomDurationMinutes("-30").ok, false);
});
