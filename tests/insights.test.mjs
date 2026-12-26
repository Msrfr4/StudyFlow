import test from "node:test";
import assert from "node:assert/strict";
import {
  bestDay, bestFocusWindow, buildHeatmap, buildInsights, dayDiff,
  examCountdowns, longestStreak, subjectBalance, weeklyComparison,
} from "../src/engine/insights.js";

const TODAY = "2026-12-26"; // Saturday

test("no data produces no insights and zeroed comparisons", () => {
  assert.deepEqual(buildInsights({ today: TODAY }), []);
  const weekly = weeklyComparison([], TODAY);
  assert.equal(weekly.thisWeek.seconds, 0);
  assert.equal(weekly.changes.seconds, 0);
  assert.equal(bestDay([]), null);
  assert.equal(longestStreak([], []), 0);
});

test("one session is not a pattern", () => {
  const insights = buildInsights({
    today: TODAY,
    daily: [{ day: TODAY, seconds: 1500, sessions: 1 }],
    hourly: [{ hour: 9, seconds: 1500, sessions: 1 }],
    bySubjectWeek: [{ subjectId: "a", name: "Robotics", seconds: 1500, sessions: 1 }],
    studyDays: [{ date: TODAY, seconds: 1500 }],
  });
  // Subject share needs >=30min this week; window needs >=5 sessions.
  assert.equal(insights.length, 0);
});

test("weekly comparison uses rolling 7-day windows with boundary days", () => {
  const daily = [
    { day: "2026-12-20", seconds: 3600, sessions: 2 }, // 6 days ago: this week
    { day: "2026-12-19", seconds: 1800, sessions: 1 }, // 7 days ago: last week
    { day: "2026-12-13", seconds: 1800, sessions: 1 }, // 13 days ago: last week
    { day: "2026-12-12", seconds: 9999, sessions: 9 }, // outside both
    { day: TODAY, seconds: 3600, sessions: 2 },
  ];
  const weekly = weeklyComparison(daily, TODAY);
  assert.equal(weekly.thisWeek.seconds, 7200);
  assert.equal(weekly.thisWeek.sessions, 4);
  assert.equal(weekly.lastWeek.seconds, 3600);
  assert.equal(weekly.changes.seconds, 100);
  assert.equal(weekly.changes.avgSeconds, 0);
});

test("heatmap covers 12 weeks, zero-fills, marks today, nulls future", () => {
  const heat = buildHeatmap([{ day: TODAY, seconds: 7200, sessions: 2 }], TODAY);
  const cells = heat.weeks.flat().filter(Boolean);
  assert.ok(cells.length >= 84 && cells.length <= 90);
  const today = cells.find((c) => c.day === TODAY);
  assert.equal(today.isToday, true);
  assert.equal(today.level, 4);
  assert.equal(heat.totalSeconds, 7200);
  // Saturday is the last row, so no future nulls in the final column.
  assert.equal(heat.weeks[heat.weeks.length - 1][6].day, TODAY);
  const levels = buildHeatmap([
    { day: "2026-12-25", seconds: 600, sessions: 1 },
    { day: "2026-12-24", seconds: 2700, sessions: 1 },
    { day: "2026-12-23", seconds: 5400, sessions: 1 },
  ], TODAY).weeks.flat().filter(Boolean);
  assert.equal(levels.find((c) => c.day === "2026-12-25").level, 1);
  assert.equal(levels.find((c) => c.day === "2026-12-24").level, 2);
  assert.equal(levels.find((c) => c.day === "2026-12-23").level, 3);
});

test("best focus window finds the strongest two hours", () => {
  const hourly = [
    { hour: 7, seconds: 3600, sessions: 3 },
    { hour: 8, seconds: 3600, sessions: 3 },
    { hour: 21, seconds: 1800, sessions: 2 },
  ];
  const win = bestFocusWindow(hourly);
  assert.equal(win.startHour, 7);
  assert.equal(win.endHour, 9);
  assert.ok(win.share > 79 && win.share < 81);
  assert.equal(bestFocusWindow([{ hour: 7, seconds: 3600, sessions: 4 }]), null);
});

test("subject balance shares sum to 100 and sort desc", () => {
  const rows = subjectBalance([
    { subjectId: "a", name: "A", seconds: 1800, sessions: 1 },
    { subjectId: "b", name: "B", seconds: 5400, sessions: 2 },
    { subjectId: "c", name: "C", seconds: 0, sessions: 0 },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, "B");
  assert.equal(rows[0].share, 75);
  assert.equal(rows[1].share, 25);
});

test("longest streak: markers extend but never create a run", () => {
  const study = [
    { date: "2026-12-20", seconds: 100 }, { date: "2026-12-21", seconds: 100 },
    { date: "2026-12-23", seconds: 100 }, { date: "2026-12-24", seconds: 100 },
    { date: "2026-12-25", seconds: 100 },
  ];
  assert.equal(longestStreak(study, []), 3);
  assert.equal(longestStreak(study, [{ date: "2026-12-22", day_type: "rest" }]), 6);
  assert.equal(longestStreak([], [{ date: "2026-12-22", day_type: "rest" }]), 0);
});

test("insights: share, trend, consistent day, neglected subject", () => {
  const daily = [
    // this week: 4 sessions avg 45min; last week: 4 sessions avg 30min
    { day: "2026-12-26", seconds: 5400, sessions: 2 },
    { day: "2026-12-24", seconds: 5400, sessions: 2 },
    { day: "2026-12-18", seconds: 3600, sessions: 2 },
    { day: "2026-12-16", seconds: 3600, sessions: 2 },
  ];
  const studyDays = ["2026-11-07", "2026-11-14", "2026-11-21", "2026-11-28", "2026-12-05", "2026-12-12", "2026-12-19"]
    .map((date) => ({ date, seconds: 3600 })); // all Saturdays
  const insights = buildInsights({
    today: TODAY,
    daily,
    bySubjectWeek: [
      { subjectId: "rob", name: "Robotics", seconds: 8640, sessions: 4 },
      { subjectId: "arch", name: "Architecture", seconds: 2160, sessions: 1 },
    ],
    bySubjectAll: [{ subjectId: "rob", name: "Robotics", seconds: 20000, sessions: 9 }],
    exams: [{ id: "e1", title: "Image final", subjectId: "img", subjectName: "Image Processing", startsAt: "2027-01-10T12:00:00" }],
    studyDays,
  });
  const ids = insights.map((i) => i.id);
  assert.ok(ids.includes("subject-share"));
  assert.ok(ids.includes("session-trend"));
  assert.ok(ids.includes("consistent-day"));
  assert.ok(ids.includes("neglected-subject"));
  assert.match(insights.find((i) => i.id === "subject-share").title, /Robotics took 80%/);
  assert.match(insights.find((i) => i.id === "consistent-day").title, /Saturday/);
});

test("neglected warning stays quiet when subject is studied or exam far", () => {
  const base = {
    today: TODAY,
    daily: [{ day: TODAY, seconds: 7200, sessions: 3 }],
    bySubjectWeek: [{ subjectId: "img", name: "Image Processing", seconds: 3600, sessions: 2 }],
  };
  const near = buildInsights({ ...base, exams: [{ id: "e", title: "x", subjectId: "img", subjectName: "Image Processing", startsAt: "2027-01-05T12:00:00" }] });
  assert.ok(!near.some((i) => i.id === "neglected-subject"));
  const far = buildInsights({ ...base, bySubjectWeek: [], exams: [{ id: "e", title: "x", subjectId: "img", subjectName: "Image Processing", startsAt: "2027-03-01T12:00:00" }] });
  assert.ok(!far.some((i) => i.id === "neglected-subject"));
});

test("exam countdowns sort by days left and attach studied seconds", () => {
  const rows = examCountdowns([
    { id: "b", title: "Later", subjectId: "s2", subjectName: "B", startsAt: "2027-01-21T09:00:00" },
    { id: "a", title: "Sooner", subjectId: "s1", subjectName: "A", startsAt: "2027-01-13T12:00:00" },
    { id: "past", title: "Past", subjectId: "s1", startsAt: "2026-12-01T12:00:00" },
  ], [{ subjectId: "s1", name: "A", seconds: 7200, sessions: 3 }], TODAY);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].id, "a");
  assert.equal(rows[0].daysLeft, 18);
  assert.equal(rows[0].studiedSeconds, 7200);
  assert.equal(rows[1].studiedSeconds, 0);
  assert.equal(dayDiff("2026-12-26", "2027-01-13"), 18);
});

test("invalid today and week counts degrade to empty instead of throwing", () => {
  assert.equal(weeklyComparison([], "not-a-date").thisWeek.seconds, 0);
  assert.deepEqual(buildHeatmap([], "2026-02-31"), { weeks: [], maxSeconds: 0, totalSeconds: 0 });
  assert.deepEqual(buildHeatmap([], TODAY, 0), { weeks: [], maxSeconds: 0, totalSeconds: 0 });
  assert.deepEqual(buildHeatmap([], TODAY, NaN), { weeks: [], maxSeconds: 0, totalSeconds: 0 });
});

test("consistent-weekday insight counts each calendar day once", () => {
  // Seven rows, all the same Saturday: one study day, not a pattern.
  const duplicated = Array.from({ length: 7 }, () => ({ date: TODAY, seconds: 1500 }));
  const insights = buildInsights({ today: TODAY, studyDays: duplicated });
  assert.ok(!insights.some(item => item.id === "consistent-day"));
});
