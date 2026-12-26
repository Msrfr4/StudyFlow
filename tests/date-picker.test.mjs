import test from "node:test";
import assert from "node:assert/strict";
import {
  addDaysToDateKey, addMonthsToDateKey, buildCalendarGrid, dateKeyFromParts,
  defaultDueDateKey, initialFocusedDateKey, isBeforeDateKey,
  keyboardTargetDateKey, nextTrapIndex, parseDateKey, shiftMonth, todayDateKey,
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

test("nextTrapIndex wraps Tab/Shift+Tab and pulls escaped focus back in", () => {
  // Forward: last wraps to first, others advance.
  assert.equal(nextTrapIndex(5, 0, false), 1);
  assert.equal(nextTrapIndex(5, 4, false), 0);
  // Backward: first wraps to last, others retreat.
  assert.equal(nextTrapIndex(5, 0, true), 4);
  assert.equal(nextTrapIndex(5, 3, true), 2);
  // Focus outside the dialog (-1 or past the end) re-enters at an edge.
  assert.equal(nextTrapIndex(5, -1, false), 0);
  assert.equal(nextTrapIndex(5, -1, true), 4);
  assert.equal(nextTrapIndex(5, 99, false), 0);
  // Single control traps onto itself; empty dialog has nowhere to go.
  assert.equal(nextTrapIndex(1, 0, false), 0);
  assert.equal(nextTrapIndex(1, 0, true), 0);
  assert.equal(nextTrapIndex(0, -1, false), -1);
});

test("keyboardTargetDateKey moves by day/week and crosses months/years", () => {
  assert.equal(keyboardTargetDateKey("2026-12-26", "ArrowRight"), "2026-12-27");
  assert.equal(keyboardTargetDateKey("2026-12-26", "ArrowLeft"), "2026-12-25");
  assert.equal(keyboardTargetDateKey("2026-12-26", "ArrowDown"), "2027-01-02");
  assert.equal(keyboardTargetDateKey("2027-01-01", "ArrowUp"), "2026-12-25");
  assert.equal(keyboardTargetDateKey("2026-12-31", "ArrowRight"), "2027-01-01");
  // Non-navigation keys and invalid input are not handled.
  assert.equal(keyboardTargetDateKey("2026-12-26", "Enter"), null);
  assert.equal(keyboardTargetDateKey("2026-12-26", "Tab"), null);
  assert.equal(keyboardTargetDateKey("", "ArrowRight"), null);
});

test("keyboardTargetDateKey Home/End jump to the Sunday/Saturday week edges", () => {
  // 2026-12-23 is a Wednesday; its week runs Sun 20th to Sat 26th.
  assert.equal(keyboardTargetDateKey("2026-12-23", "Home"), "2026-12-20");
  assert.equal(keyboardTargetDateKey("2026-12-23", "End"), "2026-12-26");
  assert.equal(keyboardTargetDateKey("2026-12-20", "Home"), "2026-12-20");
  assert.equal(keyboardTargetDateKey("2026-12-26", "End"), "2026-12-26");
});

test("keyboardTargetDateKey PageUp/PageDown move by month, Shift by year, clamping the day", () => {
  assert.equal(keyboardTargetDateKey("2026-12-26", "PageDown"), "2027-01-26");
  assert.equal(keyboardTargetDateKey("2026-12-26", "PageUp"), "2026-11-26");
  assert.equal(keyboardTargetDateKey("2026-12-26", "PageDown", { shiftKey: true }), "2027-12-26");
  assert.equal(keyboardTargetDateKey("2026-12-26", "PageUp", { shiftKey: true }), "2025-12-26");
  // Jan 31 + 1 month clamps instead of overflowing into March.
  assert.equal(keyboardTargetDateKey("2027-01-31", "PageDown"), "2027-02-28");
  assert.equal(keyboardTargetDateKey("2028-01-31", "PageDown"), "2028-02-29"); // leap year
});

test("keyboard navigation never moves before the minimum date", () => {
  const min = "2026-12-26";
  assert.equal(keyboardTargetDateKey("2026-12-26", "ArrowLeft", { min }), null);
  assert.equal(keyboardTargetDateKey("2026-12-27", "ArrowLeft", { min }), "2026-12-26");
  assert.equal(keyboardTargetDateKey("2026-12-26", "ArrowUp", { min }), null);
  assert.equal(keyboardTargetDateKey("2027-01-15", "PageUp", { min }), null);
  assert.equal(keyboardTargetDateKey("2026-12-23", "Home", { min }), null);
  assert.equal(keyboardTargetDateKey("2026-12-26", "ArrowRight", { min }), "2026-12-27");
});

test("addDays/addMonths helpers and initial focus honour min", () => {
  assert.equal(addDaysToDateKey("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysToDateKey("2026-03-01", -1), "2026-02-28");
  assert.equal(addDaysToDateKey("nope", 1), null);
  assert.equal(addMonthsToDateKey("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonthsToDateKey("2026-12-15", -14), "2025-10-15");
  assert.equal(addMonthsToDateKey("", 1), null);

  assert.equal(initialFocusedDateKey("2027-01-10", "2026-12-26"), "2027-01-10");
  assert.equal(initialFocusedDateKey("", "2026-12-26"), "2026-12-26");
  assert.equal(initialFocusedDateKey("garbage", "2026-12-26"), "2026-12-26");
  // A stale value or today before min focuses min, never a disabled day.
  assert.equal(initialFocusedDateKey("2026-12-01", "2026-12-26", "2026-12-20"), "2026-12-20");
  assert.equal(initialFocusedDateKey("", "2026-12-26", "2027-01-01"), "2027-01-01");
});
