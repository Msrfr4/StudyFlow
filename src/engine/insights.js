/**
 * Smart-insights engine for the Statistics page.
 *
 * Pure functions over already-aggregated rows (SQL does the counting in
 * db.ts; nothing here reads raw session lists, so the old LIMIT-100 stats
 * bug cannot come back through this module). Every insight is only produced
 * when the data actually supports it — thresholds below keep one lucky
 * session from becoming a "pattern". All day keys are local calendar days
 * (`yyyy-mm-dd`); a session belongs to the local day it started, matching
 * the rest of StudyFlow's statistics.
 */

const DAY_MS = 86400000;
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function parseDayKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T12:00:00");
  if (!Number.isFinite(date.getTime())) return null;
  return dayKey(date) === value ? date : null;
}

function dayKey(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function addDays(key, amount) {
  const date = parseDayKey(key);
  date.setDate(date.getDate() + amount);
  return dayKey(date);
}

/** Whole local days from `fromKey` to `toKey` (positive when toKey is later). */
export function dayDiff(fromKey, toKey) {
  const from = parseDayKey(fromKey);
  const to = parseDayKey(toKey);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function normalizeDaily(rows) {
  const map = new Map();
  for (const row of rows || []) {
    if (!parseDayKey(row?.day)) continue;
    const prev = map.get(row.day) || { day: row.day, seconds: 0, sessions: 0 };
    prev.seconds += num(row.seconds);
    prev.sessions += num(row.sessions);
    map.set(row.day, prev);
  }
  return map;
}

function windowTotals(dailyMap, today, startOffset, endOffset) {
  let seconds = 0;
  let sessions = 0;
  for (let offset = startOffset; offset <= endOffset; offset += 1) {
    const row = dailyMap.get(addDays(today, offset));
    if (row) {
      seconds += row.seconds;
      sessions += row.sessions;
    }
  }
  return { seconds, sessions, avgSeconds: sessions ? seconds / sessions : 0 };
}

function pctChange(current, previous) {
  if (!previous) return current ? null : 0; // null = "new", no meaningful %
  return ((current - previous) / previous) * 100;
}

/** Rolling last-7-days vs the 7 days before, matching the daily chart. */
export function weeklyComparison(dailyRows, today) {
  if (!parseDayKey(today)) {
    const empty = { seconds: 0, sessions: 0, avgSeconds: 0 };
    return { thisWeek: empty, lastWeek: { ...empty }, changes: { seconds: 0, sessions: 0, avgSeconds: null } };
  }
  const map = normalizeDaily(dailyRows);
  const thisWeek = windowTotals(map, today, -6, 0);
  const lastWeek = windowTotals(map, today, -13, -7);
  return {
    thisWeek,
    lastWeek,
    changes: {
      seconds: pctChange(thisWeek.seconds, lastWeek.seconds),
      sessions: pctChange(thisWeek.sessions, lastWeek.sessions),
      avgSeconds: lastWeek.sessions >= 1 && thisWeek.sessions >= 1
        ? pctChange(thisWeek.avgSeconds, lastWeek.avgSeconds)
        : null,
    },
  };
}

/**
 * GitHub-style heatmap: columns are weeks (Sunday first), rows weekdays.
 * Covers the last 12 weeks ending today; future cells are null.
 */
export function buildHeatmap(dailyRows, today, weeks = 12) {
  if (!parseDayKey(today)) return { weeks: [], maxSeconds: 0, totalSeconds: 0 };
  const weekCount = Math.floor(Number(weeks));
  if (!Number.isFinite(weekCount) || weekCount <= 0) return { weeks: [], maxSeconds: 0, totalSeconds: 0 };
  const map = normalizeDaily(dailyRows);
  const totalDays = Math.min(weekCount, 52) * 7;
  // Start on the Sunday on/before (today - totalDays + 1) so columns align.
  let start = addDays(today, -(totalDays - 1));
  start = addDays(start, -parseDayKey(start).getDay());
  const columns = [];
  let maxSeconds = 0;
  let totalSeconds = 0;
  let cursor = start;
  while (cursor <= today) {
    const column = [];
    for (let weekday = 0; weekday < 7; weekday += 1) {
      if (cursor > today) {
        column.push(null);
      } else {
        const row = map.get(cursor);
        const seconds = row ? row.seconds : 0;
        const minutes = seconds / 60;
        const level = minutes <= 0 ? 0 : minutes < 25 ? 1 : minutes < 60 ? 2 : minutes < 120 ? 3 : 4;
        column.push({ day: cursor, seconds, sessions: row ? row.sessions : 0, level, isToday: cursor === today });
        maxSeconds = Math.max(maxSeconds, seconds);
        totalSeconds += seconds;
      }
      cursor = addDays(cursor, 1);
    }
    columns.push(column);
  }
  return { weeks: columns, maxSeconds, totalSeconds };
}

/** Subject rows with share % of their window total, sorted desc. */
export function subjectBalance(rows) {
  const clean = (rows || [])
    .filter((row) => row && typeof row.name === "string")
    .map((row) => ({
      subjectId: row.subjectId ?? row.subject_id ?? null,
      name: row.name,
      color: row.color || "#7f8b97",
      seconds: num(row.seconds),
      sessions: num(row.sessions),
    }))
    .filter((row) => row.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);
  const total = clean.reduce((sum, row) => sum + row.seconds, 0);
  return clean.map((row) => ({ ...row, share: total ? (row.seconds / total) * 100 : 0 }));
}

/**
 * Longest continuity run: study days, with planned-rest/exception markers
 * extending a run that already contains study (same rule as Study rhythm).
 */
export function longestStreak(studyDays, markers) {
  const study = new Set();
  for (const item of studyDays || []) {
    const date = typeof item === "string" ? item : item?.date;
    const seconds = typeof item === "string" ? 1 : num(item?.seconds);
    if (parseDayKey(date) && seconds > 0) study.add(date);
  }
  const marked = new Set();
  for (const marker of markers || []) {
    if (parseDayKey(marker?.date) && ["rest", "exception"].includes(marker?.day_type)) marked.add(marker.date);
  }
  if (!study.size) return 0;
  const sorted = [...study].sort();
  let best = 0;
  let run = 0;
  let runHasStudy = false;
  let cursor = sorted[0];
  const last = sorted[sorted.length - 1];
  while (cursor <= last) {
    if (study.has(cursor)) {
      run += 1;
      runHasStudy = true;
    } else if (marked.has(cursor) && runHasStudy) {
      run += 1;
    } else {
      run = 0;
      runHasStudy = false;
    }
    best = Math.max(best, run);
    cursor = addDays(cursor, 1);
  }
  return best;
}

export function bestDay(dailyRows) {
  let best = null;
  for (const row of normalizeDaily(dailyRows).values()) {
    if (row.seconds > 0 && (!best || row.seconds > best.seconds)) best = row;
  }
  return best;
}

/** Best 2-hour focus window from local-hour buckets. */
export function bestFocusWindow(hourlyRows) {
  const hours = Array.from({ length: 24 }, () => ({ seconds: 0, sessions: 0 }));
  for (const row of hourlyRows || []) {
    const hour = Number(row?.hour);
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) continue;
    hours[hour].seconds += num(row.seconds);
    hours[hour].sessions += num(row.sessions);
  }
  const totalSessions = hours.reduce((sum, h) => sum + h.sessions, 0);
  if (totalSessions < 5) return null;
  let best = null;
  for (let start = 0; start < 24; start += 1) {
    const next = hours[(start + 1) % 24];
    const seconds = hours[start].seconds + next.seconds;
    const sessions = hours[start].sessions + next.sessions;
    if (!best || seconds > best.seconds) best = { startHour: start, endHour: (start + 2) % 24, seconds, sessions };
  }
  if (!best || best.sessions < 3 || best.seconds < 30 * 60) return null;
  const totalSeconds = hours.reduce((sum, h) => sum + h.seconds, 0);
  return { ...best, share: totalSeconds ? (best.seconds / totalSeconds) * 100 : 0 };
}

export function formatHour(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return "12 AM";
  if (h === 12) return "12 PM";
  return h < 12 ? `${h} AM` : `${h - 12} PM`;
}

function minutes(seconds) {
  return Math.round(seconds / 60);
}

/**
 * Human insight sentences. Only data-supported ones are returned; the UI
 * shows a graceful empty state when this is empty.
 */
export function buildInsights({ today, daily = [], hourly = [], bySubjectWeek = [], bySubjectAll = [], exams = [], studyDays = [] } = {}) {
  if (!parseDayKey(today)) return [];
  const insights = [];
  const weekly = weeklyComparison(daily, today);

  const window = bestFocusWindow(hourly);
  if (window) {
    insights.push({
      id: "best-window",
      kind: "window",
      title: `Your strongest focus window is ${formatHour(window.startHour)}–${formatHour(window.endHour)}`,
      text: `${Math.round(window.share)}% of your recorded focus starts in those two hours. Protect that slot for hard material.`,
    });
  }

  const weekBalance = subjectBalance(bySubjectWeek);
  if (weekBalance.length && weekly.thisWeek.seconds >= 30 * 60) {
    const top = weekBalance[0];
    insights.push({
      id: "subject-share",
      kind: "subject",
      title: `${top.name} took ${Math.round(top.share)}% of your focus this week`,
      text: `${minutes(top.seconds)} minutes across ${top.sessions} session${top.sessions === 1 ? "" : "s"} in the last 7 days.`,
    });
  }

  const { thisWeek, lastWeek, changes } = weekly;
  if (thisWeek.sessions >= 3 && lastWeek.sessions >= 3 && changes.avgSeconds !== null && Math.abs(changes.avgSeconds) >= 10) {
    const up = changes.avgSeconds > 0;
    insights.push({
      id: "session-trend",
      kind: "trend",
      title: `Your average session is ${up ? "up" : "down"} ${Math.abs(Math.round(changes.avgSeconds))}%`,
      text: `${minutes(thisWeek.avgSeconds)} minutes per session this week vs ${minutes(lastWeek.avgSeconds)} last week.`,
    });
  }

  // Most consistent weekday: the weekday with the most actual study days.
  const weekdayCounts = new Map();
  const countedDates = new Set();
  for (const item of studyDays || []) {
    const date = typeof item === "string" ? item : item?.date;
    const seconds = typeof item === "string" ? 1 : num(item?.seconds);
    const parsed = parseDayKey(date);
    // One calendar day counts once, however many rows describe it.
    if (!parsed || seconds <= 0 || countedDates.has(date)) continue;
    countedDates.add(date);
    weekdayCounts.set(parsed.getDay(), (weekdayCounts.get(parsed.getDay()) || 0) + 1);
  }
  const totalStudyDays = [...weekdayCounts.values()].reduce((a, b) => a + b, 0);
  if (totalStudyDays >= 7) {
    const [weekday, count] = [...weekdayCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (count >= 3) {
      insights.push({
        id: "consistent-day",
        kind: "rhythm",
        title: `${WEEKDAY_NAMES[weekday]} is your most consistent study day`,
        text: `You have studied on ${count} ${WEEKDAY_NAMES[weekday]}s so far — your rhythm is real there.`,
      });
    }
  }

  // Neglected subject: nearest upcoming exam whose subject got little/no
  // focus in the last 7 days.
  const weekBySubject = new Map(weekBalance.map((row) => [row.subjectId, row]));
  const allBySubject = new Map(subjectBalance(bySubjectAll).map((row) => [row.subjectId, row]));
  const upcoming = (exams || [])
    .filter((exam) => exam && exam.subjectId && exam.startsAt)
    .map((exam) => ({ ...exam, daysLeft: dayDiff(today, dayKey(new Date(exam.startsAt))) }))
    .filter((exam) => exam.daysLeft !== null && exam.daysLeft >= 0 && exam.daysLeft <= 30)
    .sort((a, b) => a.daysLeft - b.daysLeft);
  for (const exam of upcoming) {
    const weekRow = weekBySubject.get(exam.subjectId);
    const weekSeconds = weekRow ? weekRow.seconds : 0;
    const share = weekly.thisWeek.seconds ? (weekSeconds / weekly.thisWeek.seconds) * 100 : 0;
    if (weekSeconds === 0 || share < 10) {
      const name = exam.subjectName || allBySubject.get(exam.subjectId)?.name || exam.title;
      insights.push({
        id: "neglected-subject",
        kind: "warning",
        title: `${name} needs attention before its exam`,
        text: weekSeconds === 0
          ? `No recorded focus on it in the last 7 days, and the exam is in ${exam.daysLeft} day${exam.daysLeft === 1 ? "" : "s"}. One session today breaks the ice.`
          : `Only ${minutes(weekSeconds)} minutes this week (${Math.round(share)}% of your focus), with the exam in ${exam.daysLeft} day${exam.daysLeft === 1 ? "" : "s"}.`,
      });
      break;
    }
  }

  return insights;
}

/** Upcoming exams with countdown + hours studied on their subject. */
export function examCountdowns(exams, bySubjectAll, today) {
  const studied = new Map(subjectBalance(bySubjectAll).map((row) => [row.subjectId, row.seconds]));
  return (exams || [])
    .filter((exam) => exam && exam.startsAt && Number.isFinite(new Date(exam.startsAt).getTime()))
    .map((exam) => ({
      id: exam.id,
      title: exam.title,
      subjectId: exam.subjectId ?? null,
      subjectName: exam.subjectName || null,
      color: exam.color || "#7f8b97",
      startsAt: exam.startsAt,
      daysLeft: dayDiff(today, dayKey(new Date(exam.startsAt))),
      studiedSeconds: exam.subjectId ? studied.get(exam.subjectId) || 0 : 0,
    }))
    .filter((exam) => exam.daysLeft !== null && exam.daysLeft >= 0)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}
