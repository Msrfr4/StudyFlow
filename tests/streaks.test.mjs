import test from "node:test";
import assert from "node:assert/strict";
import { calculateStudyRhythm } from "../src/engine/streaks.js";

const study = (...dates) => dates.map(date => ({ date, seconds: 1500 }));
const marker = (date, day_type, note = "") => ({ date, day_type, note });

test("consecutive verified study days form the current streak", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-23", "2026-12-24", "2026-12-25"),
  });
  assert.equal(result.currentStreakDays, 3);
  assert.equal(result.studyDaysInStreak, 3);
  assert.equal(result.studyDaysLast30, 3);
  assert.equal(result.awaitingToday, false);
  assert.deepEqual(result.includedDates.map(day => day.date), ["2026-12-23", "2026-12-24", "2026-12-25"]);
});

test("a planned rest day preserves continuity but does not count as a study day", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-23", "2026-12-25"),
    markers: [marker("2026-12-24", "rest", "Recovery day")],
  });
  assert.equal(result.currentStreakDays, 3);
  assert.equal(result.studyDaysInStreak, 2);
  assert.equal(result.restDaysInStreak, 1);
  assert.equal(result.studyDaysLast30, 2);
  assert.equal(result.includedDates[1].status, "rest");
});

test("an exception day preserves continuity without adding focus activity", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-23", "2026-12-25"),
    markers: [marker("2026-12-24", "exception", "Unexpected travel")],
  });
  assert.equal(result.currentStreakDays, 3);
  assert.equal(result.exceptionDaysInStreak, 1);
  assert.equal(result.studyDaysInStreak, 2);
});

test("an unmarked missed day breaks the continuity streak", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-22", "2026-12-24", "2026-12-25"),
  });
  assert.equal(result.currentStreakDays, 2);
  assert.equal(result.streakStartDate, "2026-12-24");
  assert.equal(result.studyDaysInStreak, 2);
});

test("an unmarked current day does not prematurely break yesterday's active streak", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-23", "2026-12-24"),
  });
  assert.equal(result.currentStreakDays, 2);
  assert.equal(result.awaitingToday, true);
  assert.equal(result.todayStatus, "today_open");
  assert.equal(result.includedDates.at(-1).date, "2026-12-24");
});

test("real focus activity takes precedence over a rest or exception marker", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-25"),
    markers: [marker("2026-12-25", "rest")],
  });
  assert.equal(result.todayStatus, "study");
  assert.equal(result.currentStreakDays, 1);
  assert.equal(result.studyDaysInStreak, 1);
  assert.equal(result.restDaysInStreak, 0);
});

test("rest or exception markers before the first study day cannot extend the streak backward", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-25"),
    markers: [marker("2026-12-23", "rest"), marker("2026-12-24", "exception")],
  });
  assert.equal(result.currentStreakDays, 1);
  assert.equal(result.studyDaysInStreak, 1);
  assert.equal(result.restDaysInStreak, 0);
  assert.equal(result.exceptionDaysInStreak, 0);
  assert.deepEqual(result.includedDates.map(day => day.date), ["2026-12-25"]);
});

test("rest-only markers cannot create a streak without verified study", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    markers: [marker("2026-12-23", "rest"), marker("2026-12-24", "exception"), marker("2026-12-25", "rest")],
  });
  assert.equal(result.currentStreakDays, 0);
  assert.deepEqual(result.includedDates, []);
});

test("future rest markers are visible but do not count toward the current streak", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-12-25"),
    markers: [marker("2026-12-26", "rest")],
  });
  assert.equal(result.currentStreakDays, 1);
  assert.equal(result.calendar.find(day => day.date === "2026-12-25").status, "study");
  assert.equal(result.calendar.find(day => day.date === "2026-12-26").status, "rest");
  assert.equal(result.calendar.find(day => day.date === "2026-12-27").status, "upcoming");
  assert.equal(result.currentStreakDays, 1);
});

test("study-day count is based on verified activity inside the last 30 calendar days", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: study("2026-11-24", "2026-11-26", "2026-12-01", "2026-12-25"),
    markers: [marker("2026-12-24", "rest")],
  });
  assert.equal(result.studyDaysLast30, 3);
});

test("last-30-day study count is independent of the visible calendar window", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    calendarDays: 14,
    studyDays: study("2026-11-26", "2026-12-01", "2026-12-25", "2026-11-25"),
  });
  assert.equal(result.studyDaysLast30, 3);
  assert.equal(result.calendar.length, 14);
});

test("calendar arithmetic crosses month and year boundaries", () => {
  const result = calculateStudyRhythm({
    today: "2027-01-02",
    studyDays: study("2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"),
    markers: [marker("2027-01-01", "exception")],
  });
  assert.equal(result.currentStreakDays, 4);
  assert.deepEqual(result.includedDates.map(day => day.date), [
    "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02",
  ]);
});

test("duplicate evidence accumulates and invalid markers are ignored", () => {
  const result = calculateStudyRhythm({
    today: "2026-12-25",
    studyDays: [{ date: "2026-12-25", seconds: 300 }, { date: "2026-12-25", seconds: 120 }],
    markers: [marker("2026-12-25", "holiday"), marker("2026-02-31", "rest")],
  });
  assert.equal(result.currentStreakDays, 1);
  assert.equal(result.includedDates[0].seconds, 420);
});

test("invalid today date and non-array inputs are rejected", () => {
  assert.throws(() => calculateStudyRhythm({ today: "2026-02-31" }), /valid local today/i);
  assert.throws(() => calculateStudyRhythm({ today: "2026-12-25", studyDays: null }), /must be arrays/i);
});
