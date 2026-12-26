// Pure helpers for the custom calendar date picker.
// Dates are local calendar keys "YYYY-MM-DD" — the same format the app
// already stores, so no stored data changes shape.

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDateKey(value) {
  const match = DATE_KEY_RE.exec(String(value || ""));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]); // 1-12
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  // Reject overflow dates such as 2026-02-31.
  const probe = new Date(year, month - 1, day);
  if (probe.getFullYear() !== year || probe.getMonth() !== month - 1 || probe.getDate() !== day) return null;
  return { year, month, day };
}

export function dateKeyFromParts(year, month, day) {
  const date = new Date(year, month - 1, day);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todayDateKey(now = new Date()) {
  return dateKeyFromParts(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Default due date for a newly created task: today, local time. */
export function defaultDueDateKey(now = new Date()) {
  return todayDateKey(now);
}

/** Shift a {year, month} view by delta months, wrapping years. */
export function shiftMonth(year, month, delta) {
  const total = year * 12 + (month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

/**
 * Six-week (42 cell) calendar grid for a month view, weeks starting
 * Sunday. Cells outside the month are included and flagged so the UI
 * can mute them; every cell carries its full date key.
 */
export function buildCalendarGrid(year, month) {
  const first = new Date(year, month - 1, 1);
  const startOffset = first.getDay(); // 0 = Sunday
  const cells = [];
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(year, month - 1, 1 - startOffset + index);
    cells.push({
      dateKey: dateKeyFromParts(date.getFullYear(), date.getMonth() + 1, date.getDate()),
      day: date.getDate(),
      inMonth: date.getMonth() === month - 1,
    });
  }
  return cells;
}

/** True when dateKey is strictly before minKey (both YYYY-MM-DD). */
export function isBeforeDateKey(dateKey, minKey) {
  if (!parseDateKey(dateKey) || !parseDateKey(minKey)) return false;
  return dateKey < minKey; // ISO keys sort chronologically
}
