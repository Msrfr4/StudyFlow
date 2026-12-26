/**
 * Local-calendar helpers for focus-session statistics.
 *
 * Focus sessions store `started_at` as a UTC ISO timestamp, but "today" and
 * the last seven days are local calendar concepts. These helpers convert
 * local midnights to ISO instants so SQL can compare `started_at` against
 * [start, end) bounds, and zero-fill daily totals for every local day in a
 * window (including days with no sessions).
 *
 * All day arithmetic goes through local `Date` construction
 * (`new Date(year, month, day + offset)`), never fixed 24-hour offsets, so
 * DST spring-forward/fall-back days (23h/25h) land on the correct local
 * midnights.
 */

function assertValidDate(date, name) {
  if (!(date instanceof Date) || !Number.isFinite(date.getTime())) {
    throw new Error(`${name} must be a valid Date.`);
  }
}

function localMidnight(date, offsetDays) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays);
}

/** Local calendar day key, `yyyy-mm-dd`, from a Date's local components. */
export function localDayKey(date) {
  assertValidDate(date, "date");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * ISO instant of local midnight on `date`'s local calendar day, shifted by
 * `offsetDays` local calendar days (negative for earlier days).
 */
export function localMidnightISO(date, offsetDays = 0) {
  assertValidDate(date, "date");
  if (!Number.isInteger(offsetDays)) {
    throw new Error("offsetDays must be an integer number of days.");
  }
  return localMidnight(date, offsetDays).toISOString();
}

/**
 * The seven local calendar days ending today (relative to `now`).
 * Returns ISO bounds [startISO, endISO) — start is local midnight six days
 * ago, end is tomorrow's local midnight (exclusive) — plus the seven local
 * day keys in chronological order.
 */
export function sevenDayWindow(now = new Date()) {
  assertValidDate(now, "now");
  const days = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    days.push(localDayKey(localMidnight(now, offset)));
  }
  return {
    startISO: localMidnightISO(now, -6),
    endISO: localMidnightISO(now, 1),
    days,
  };
}

/**
 * Expand sparse daily total rows ({day, seconds}, e.g. from a SQL
 * GROUP BY local day) to exactly the given days, in order, zero-filled.
 * Rows for days outside `days` are ignored; duplicate rows for one day sum.
 */
export function fillDailyTotals(rows, days) {
  const secondsByDay = new Map();
  for (const row of rows || []) {
    if (!row || typeof row.day !== "string") continue;
    const seconds = Number(row.seconds);
    if (!Number.isFinite(seconds)) continue;
    secondsByDay.set(row.day, (secondsByDay.get(row.day) || 0) + seconds);
  }
  return (days || []).map((day) => ({ day, seconds: secondsByDay.get(day) || 0 }));
}
