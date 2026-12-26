import test from "node:test";
import assert from "node:assert/strict";
import { fillDailyTotals, localDayKey, localMidnightISO, sevenDayWindow } from "../src/engine/focus-stats.js";

// Pin a DST-observing zone so the DST cases below are real regardless of the
// runner's TZ. Node applies process.env.TZ changes on POSIX; the DST test
// still guards on an actual offset change and skips if that did not take.
process.env.TZ = "America/New_York";

// Local wall-clock construction: new Date(y, m, d, ...) is local time in
// whatever zone is active, so these expectations hold in any TZ.
const local = (y, m, d, hh = 0, mm = 0, ss = 0, ms = 0) => new Date(y, m, d, hh, mm, ss, ms);
const inWindow = (instant, startISO, endISO) => {
  const iso = instant.toISOString();
  return iso >= startISO && iso < endISO;
};

test("localMidnightISO returns local midnight shifted by whole local days", () => {
  const now = local(2026, 11, 25, 21, 39, 28);
  assert.equal(localMidnightISO(now), local(2026, 11, 25).toISOString());
  assert.equal(localMidnightISO(now, 1), local(2026, 11, 26).toISOString());
  assert.equal(localMidnightISO(now, -6), local(2026, 11, 19).toISOString());
  // The returned instant really is 00:00 local time.
  const midnight = new Date(localMidnightISO(now, 1));
  assert.deepEqual(
    [midnight.getFullYear(), midnight.getMonth(), midnight.getDate(), midnight.getHours(), midnight.getMinutes()],
    [2026, 11, 26, 0, 0],
  );
  assert.throws(() => localMidnightISO(new Date("not a date")), /valid Date/i);
  assert.throws(() => localMidnightISO(now, 0.5), /integer/i);
});

test("sevenDayWindow covers exactly the seven local days ending today", () => {
  const now = local(2026, 11, 25, 21, 39);
  const week = sevenDayWindow(now);
  assert.deepEqual(week.days, [
    "2026-12-19", "2026-12-20", "2026-12-21", "2026-12-22",
    "2026-12-23", "2026-12-24", "2026-12-25",
  ]);
  assert.equal(week.startISO, localMidnightISO(now, -6));
  assert.equal(week.endISO, localMidnightISO(now, 1));
  assert.equal(week.days.length, 7);
  assert.equal(week.days[6], localDayKey(now));
});

test("sessions just before and after local midnight land on the right day", () => {
  const now = local(2026, 11, 25, 12, 0);
  const todayStart = localMidnightISO(now, 0);
  const tomorrowStart = localMidnightISO(now, 1);

  const justBeforeMidnight = local(2026, 11, 25, 23, 59, 59, 999);
  const exactlyMidnight = local(2026, 11, 26, 0, 0, 0, 0);
  const justAfterMidnight = local(2026, 11, 26, 0, 0, 0, 1);
  const startOfToday = local(2026, 11, 25, 0, 0, 0, 0);
  const endOfYesterday = local(2026, 11, 24, 23, 59, 59, 999);

  assert.equal(inWindow(justBeforeMidnight, todayStart, tomorrowStart), true);
  assert.equal(inWindow(startOfToday, todayStart, tomorrowStart), true);
  // Upper bound is exclusive: midnight itself belongs to the next day only.
  assert.equal(inWindow(exactlyMidnight, todayStart, tomorrowStart), false);
  assert.equal(inWindow(justAfterMidnight, todayStart, tomorrowStart), false);
  assert.equal(inWindow(endOfYesterday, todayStart, tomorrowStart), false);

  const nextDay = local(2026, 11, 26, 12, 0);
  assert.equal(inWindow(exactlyMidnight, localMidnightISO(nextDay, 0), localMidnightISO(nextDay, 1)), true);
});

test("local day assignment does not follow the UTC date", () => {
  // 00:30 local: in zones ahead of UTC the UTC date is still yesterday, in
  // zones behind UTC a 23:30 local time is already tomorrow in UTC. Either
  // way the session must count toward its local calendar day.
  const earlyLocal = local(2026, 11, 25, 0, 30);
  const lateLocal = local(2026, 11, 25, 23, 30);
  assert.equal(localDayKey(earlyLocal), "2026-12-25");
  assert.equal(localDayKey(lateLocal), "2026-12-25");
  const week = sevenDayWindow(local(2026, 11, 25, 12, 0));
  assert.equal(week.days[6], "2026-12-25");
  assert.equal(inWindow(earlyLocal, localMidnightISO(earlyLocal, 0), localMidnightISO(earlyLocal, 1)), true);
  assert.equal(inWindow(lateLocal, localMidnightISO(lateLocal, 0), localMidnightISO(lateLocal, 1)), true);
  // When the zone makes UTC and local dates differ, prove the key is local.
  if (earlyLocal.toISOString().slice(0, 10) !== "2026-12-25") {
    assert.notEqual(localDayKey(earlyLocal), earlyLocal.toISOString().slice(0, 10));
  }
  if (lateLocal.toISOString().slice(0, 10) !== "2026-12-25") {
    assert.notEqual(localDayKey(lateLocal), lateLocal.toISOString().slice(0, 10));
  }
});

test("seven-day window crosses month and year boundaries with seven days", () => {
  const newYear = sevenDayWindow(local(2027, 0, 1, 9, 0));
  assert.deepEqual(newYear.days, [
    "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29",
    "2026-12-30", "2026-12-31", "2027-01-01",
  ]);
  assert.equal(newYear.startISO, local(2026, 11, 26).toISOString());
  assert.equal(newYear.endISO, local(2027, 0, 2).toISOString());

  const marchFirst = sevenDayWindow(local(2026, 2, 1, 9, 0)); // 2026 is not a leap year
  assert.deepEqual(marchFirst.days, [
    "2026-02-23", "2026-02-24", "2026-02-25", "2026-02-26",
    "2026-02-27", "2026-02-28", "2026-03-01",
  ]);
});

test("adjacent windows share a boundary and never overlap", () => {
  const day = local(2026, 11, 25, 12, 0);
  const nextDay = local(2026, 11, 26, 12, 0);
  // Today windows: [midnight, tomorrow) then [tomorrow, day after).
  assert.equal(localMidnightISO(day, 1), localMidnightISO(nextDay, 0));
  const boundary = new Date(localMidnightISO(day, 1));
  assert.equal(inWindow(boundary, localMidnightISO(day, 0), localMidnightISO(day, 1)), false);
  assert.equal(inWindow(boundary, localMidnightISO(nextDay, 0), localMidnightISO(nextDay, 1)), true);

  // Seven-day windows a week apart tile exactly: end of one is start of next.
  const first = sevenDayWindow(day);
  const second = sevenDayWindow(local(2027, 0, 1, 12, 0));
  assert.equal(first.endISO, second.startISO);
  assert.equal(new Set([...first.days, ...second.days]).size, 14);
});

test("DST spring-forward and fall-back days keep correct local midnights", (t) => {
  // America/New_York 2026: spring forward Sun Mar 8, fall back Sun Nov 1.
  const beforeSpring = local(2026, 2, 7, 12, 0).getTimezoneOffset();
  const afterSpring = local(2026, 2, 9, 12, 0).getTimezoneOffset();
  if (beforeSpring === afterSpring) {
    t.skip("runner timezone has no DST transition on these dates");
    return;
  }
  const hourMs = 3600_000;

  // Spring-forward local day is 23 hours between midnights.
  const springDay = local(2026, 2, 8, 12, 0);
  const springSpan = Date.parse(localMidnightISO(springDay, 1)) - Date.parse(localMidnightISO(springDay, 0));
  assert.equal(springSpan, 23 * hourMs);
  const springWeek = sevenDayWindow(springDay);
  assert.deepEqual(springWeek.days, [
    "2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05",
    "2026-03-06", "2026-03-07", "2026-03-08",
  ]);
  assert.equal(Date.parse(springWeek.endISO) - Date.parse(springWeek.startISO), 7 * 24 * hourMs - hourMs);
  // 01:30 (before the jump) and 03:30 (after) are both on Mar 8 locally.
  assert.equal(inWindow(local(2026, 2, 8, 1, 30), localMidnightISO(springDay, 0), localMidnightISO(springDay, 1)), true);
  assert.equal(inWindow(local(2026, 2, 8, 3, 30), localMidnightISO(springDay, 0), localMidnightISO(springDay, 1)), true);

  // Fall-back local day is 25 hours between midnights.
  const fallDay = local(2026, 10, 1, 12, 0);
  const fallSpan = Date.parse(localMidnightISO(fallDay, 1)) - Date.parse(localMidnightISO(fallDay, 0));
  assert.equal(fallSpan, 25 * hourMs);
  const fallWeek = sevenDayWindow(fallDay);
  assert.deepEqual(fallWeek.days, [
    "2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29",
    "2026-10-30", "2026-10-31", "2026-11-01",
  ]);
  assert.equal(Date.parse(fallWeek.endISO) - Date.parse(fallWeek.startISO), 7 * 24 * hourMs + hourMs);
  assert.equal(inWindow(local(2026, 10, 1, 23, 30), localMidnightISO(fallDay, 0), localMidnightISO(fallDay, 1)), true);
  assert.equal(inWindow(local(2026, 10, 2, 0, 30), localMidnightISO(fallDay, 0), localMidnightISO(fallDay, 1)), false);
});

test("fillDailyTotals zero-fills to exactly the window days and preserves rows", () => {
  const { days } = sevenDayWindow(local(2026, 11, 25, 12, 0));
  const rows = [
    { day: "2026-12-25", seconds: 3600 },
    { day: "2026-12-19", seconds: 1800 },
    { day: "2026-12-21", seconds: 900 },
    { day: "2026-12-21", seconds: 300 }, // duplicate day rows sum
    { day: "2026-12-18", seconds: 9999 }, // outside the window: ignored
    { day: "2026-12-26", seconds: 9999 }, // tomorrow: ignored
  ];
  const filled = fillDailyTotals(rows, days);
  assert.deepEqual(filled, [
    { day: "2026-12-19", seconds: 1800 },
    { day: "2026-12-20", seconds: 0 },
    { day: "2026-12-21", seconds: 1200 },
    { day: "2026-12-22", seconds: 0 },
    { day: "2026-12-23", seconds: 0 },
    { day: "2026-12-24", seconds: 0 },
    { day: "2026-12-25", seconds: 3600 },
  ]);
  // Every source row inside the window is reflected in the output.
  for (const row of rows.filter((r) => days.includes(r.day))) {
    assert.ok(filled.find((entry) => entry.day === row.day).seconds >= row.seconds);
  }
  assert.deepEqual(fillDailyTotals([], days).map((entry) => entry.seconds), [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(fillDailyTotals(null, days).length, 7);
});


test("decided rule: a session crossing midnight counts entirely to its start day", () => {
  // Mohamed's decision (PR #20): bucketing is by started_at local day only;
  // elapsed time is never split across the two days.
  const started = local(2026, 11, 25, 23, 30);
  const ended = local(2026, 11, 26, 0, 30);
  assert.equal(localDayKey(started), "2026-12-25");
  assert.equal(localDayKey(ended), "2026-12-26");
  // The whole session falls inside the start day's [midnight, tomorrow) window
  // and outside the next day's window, regardless of when it ended.
  const startISO = started.toISOString();
  assert.equal(startISO >= localMidnightISO(started, 0) && startISO < localMidnightISO(started, 1), true);
  assert.equal(startISO >= localMidnightISO(ended, 0) && startISO < localMidnightISO(ended, 1), false);
});
