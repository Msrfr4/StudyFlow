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

/** Add (or subtract) whole days to a date key, crossing months/years. */
export function addDaysToDateKey(dateKey, delta) {
  const parts = parseDateKey(dateKey);
  if (!parts) return null;
  return dateKeyFromParts(parts.year, parts.month, parts.day + delta);
}

/**
 * Add (or subtract) whole months to a date key. The day is clamped to the
 * target month's length, so Jan 31 + 1 month lands on Feb 28/29 instead
 * of overflowing into March.
 */
export function addMonthsToDateKey(dateKey, delta) {
  const parts = parseDateKey(dateKey);
  if (!parts) return null;
  const view = shiftMonth(parts.year, parts.month, delta);
  const lastDay = new Date(view.year, view.month, 0).getDate();
  return dateKeyFromParts(view.year, view.month, Math.min(parts.day, lastDay));
}

/**
 * Date key that should receive focus when the picker opens: the selected
 * value, else today — but never a disabled day before `min`.
 */
export function initialFocusedDateKey(value, today, min) {
  const candidate = parseDateKey(value) ? value : today;
  if (min && parseDateKey(min) && isBeforeDateKey(candidate, min)) return min;
  return candidate;
}

/**
 * Keyboard navigation inside the calendar grid (APG date-picker pattern):
 * arrows move by a day/week, Home/End jump to the week's Sunday/Saturday,
 * PageUp/PageDown move by a month (with Shift, by a year). Returns the
 * target date key, or null when the key is not a navigation key or the
 * target would fall before `min` (focus then stays put).
 */
export function keyboardTargetDateKey(currentKey, key, options = {}) {
  const parts = parseDateKey(currentKey);
  if (!parts) return null;
  let target = null;
  switch (key) {
    case "ArrowLeft": target = addDaysToDateKey(currentKey, -1); break;
    case "ArrowRight": target = addDaysToDateKey(currentKey, 1); break;
    case "ArrowUp": target = addDaysToDateKey(currentKey, -7); break;
    case "ArrowDown": target = addDaysToDateKey(currentKey, 7); break;
    case "Home": {
      const weekday = new Date(parts.year, parts.month - 1, parts.day).getDay();
      target = addDaysToDateKey(currentKey, -weekday);
      break;
    }
    case "End": {
      const weekday = new Date(parts.year, parts.month - 1, parts.day).getDay();
      target = addDaysToDateKey(currentKey, 6 - weekday);
      break;
    }
    case "PageUp": target = addMonthsToDateKey(currentKey, options.shiftKey ? -12 : -1); break;
    case "PageDown": target = addMonthsToDateKey(currentKey, options.shiftKey ? 12 : 1); break;
    default: return null;
  }
  if (target && options.min && isBeforeDateKey(target, options.min)) return null;
  return target;
}

/**
 * Focus-trap step for the modal picker: given how many focusable controls
 * the dialog has and which one currently holds focus (-1 when focus is
 * outside the dialog), return the index Tab / Shift+Tab should move to.
 * Wraps at both ends, and pulls escaped focus back to the first (Tab) or
 * last (Shift+Tab) control. Returns -1 when there is nothing to focus.
 */
export function nextTrapIndex(count, currentIndex, shiftKey) {
  const total = Math.floor(Number(count));
  if (!Number.isFinite(total) || total <= 0) return -1;
  const current = Math.floor(Number(currentIndex));
  if (!Number.isFinite(current) || current < 0 || current >= total) {
    return shiftKey ? total - 1 : 0;
  }
  return shiftKey ? (current - 1 + total) % total : (current + 1) % total;
}
