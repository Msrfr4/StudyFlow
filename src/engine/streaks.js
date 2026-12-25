function parseDateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + "T12:00:00");
  if (!Number.isFinite(date.getTime())) return null;
  const key = date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  return key === value ? date : null;
}

function dateKey(date) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
}

function addDays(value, amount) {
  const date = parseDateKey(value);
  if (!date) throw new Error("A valid local calendar date is required.");
  date.setDate(date.getDate() + amount);
  return dateKey(date);
}

function normalizeStudyDays(studyDays) {
  const result = new Map();
  for (const item of studyDays || []) {
    const date = typeof item === "string" ? item : item?.date;
    const seconds = typeof item === "string" ? 1 : Number(item?.seconds || 0);
    if (parseDateKey(date) && Number.isFinite(seconds) && seconds > 0) {
      result.set(date, (result.get(date) || 0) + seconds);
    }
  }
  return result;
}

function normalizeMarkers(markers) {
  const result = new Map();
  for (const marker of markers || []) {
    if (!parseDateKey(marker?.date) || !["rest", "exception"].includes(marker?.day_type)) continue;
    result.set(marker.date, {
      date: marker.date,
      day_type: marker.day_type,
      note: typeof marker.note === "string" ? marker.note : "",
    });
  }
  return result;
}

function statusFor(date, studyMap, markerMap, today) {
  if ((studyMap.get(date) || 0) > 0) return "study";
  const marker = markerMap.get(date);
  if (marker) return marker.day_type;
  if (date > today) return "upcoming";
  return date === today ? "today_open" : "missed";
}

/**
 * A study day requires verified completed focus time. A planned rest or
 * exception marker preserves an existing continuity run but never creates
 * study activity. An unmarked missed day ends the run.
 *
 * An unmarked current day is treated as still in progress: yesterday's run
 * remains active until today has either study/marker evidence or is no longer
 * the current date.
 */
export function calculateStudyRhythm({
  today,
  studyDays = [],
  markers = [],
  calendarDays = 35,
} = {}) {
  if (!parseDateKey(today)) throw new Error("A valid local today date is required.");
  if (!Array.isArray(studyDays) || !Array.isArray(markers)) {
    throw new Error("Study days and rest markers must be arrays.");
  }

  const studyMap = normalizeStudyDays(studyDays);
  const markerMap = normalizeMarkers(markers);
  const displayDays = Math.max(7, Math.min(70, Math.floor(Number(calendarDays) || 35)));
  // Keep the upcoming week visible so users can see dates they have marked
  // for planned rest, while retaining a useful history window.
  const futureDays = displayDays >= 14 ? 7 : 0;
  const pastDays = displayDays - futureDays - 1;
  const calendar = [];
  for (let offset = -pastDays; offset <= futureDays; offset += 1) {
    const date = addDays(today, offset);
    const status = statusFor(date, studyMap, markerMap, today);
    calendar.push({
      date,
      status,
      seconds: studyMap.get(date) || 0,
      marker: markerMap.get(date) || null,
    });
  }

  const thirtyDayStart = addDays(today, -29);
  const studyDaysLast30 = [...studyMap.keys()]
    .filter(date => date >= thirtyDayStart && date <= today)
    .length;

  const todayStatus = statusFor(today, studyMap, markerMap, today);
  const awaitingToday = todayStatus === "today_open";
  let cursor = awaitingToday ? addDays(today, -1) : today;
  const includedReverse = [];
  const maxHistoryDays = 36600;

  for (let index = 0; index < maxHistoryDays; index += 1) {
    const status = statusFor(cursor, studyMap, markerMap, today);
    if (status === "missed") break;
    includedReverse.push({ date: cursor, status, seconds: studyMap.get(cursor) || 0 });
    cursor = addDays(cursor, -1);
  }

  // Markers can bridge an existing streak, but cannot start one before
  // the first verified study day. includedReverse is newest-to-oldest, so
  // retain only dates through the earliest study day found in this run.
  let earliestStudyIndex = -1;
  for (let index = 0; index < includedReverse.length; index += 1) {
    if (includedReverse[index].status === "study") earliestStudyIndex = index;
  }
  const includedDays = earliestStudyIndex >= 0
    ? includedReverse.slice(0, earliestStudyIndex + 1).reverse()
    : [];
  const currentStreakDays = includedDays.length;
  const studyDaysInStreak = includedDays.filter(day => day.status === "study").length;
  const restDaysInStreak = includedDays.filter(day => day.status === "rest").length;
  const exceptionDaysInStreak = includedDays.filter(day => day.status === "exception").length;

  return {
    today,
    todayStatus,
    awaitingToday: awaitingToday && currentStreakDays > 0,
    currentStreakDays,
    studyDaysInStreak,
    restDaysInStreak,
    exceptionDaysInStreak,
    studyDaysLast30,
    streakStartDate: includedDays[0]?.date || null,
    streakEndDate: includedDays[includedDays.length - 1]?.date || null,
    includedDates: includedDays.map(day => ({ ...day })),
    calendar,
  };
}
