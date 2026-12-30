import { languageLocale, storedLanguage } from "../engine/i18n.js";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import {
  addMonthsToDateKey, buildCalendarGrid, initialFocusedDateKey, isBeforeDateKey,
  keyboardTargetDateKey, nextTrapIndex, parseDateKey, shiftMonth, todayDateKey,
} from "../engine/date-picker.js";

type DateFieldProps = {
  /** Local date key "YYYY-MM-DD", or "" for no date. */
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  /** Earliest selectable date key; earlier days are disabled. */
  min?: string;
  /** Show a Clear action that sets the value back to "". */
  allowClear?: boolean;
  className?: string;
};

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const FOCUSABLE_SELECTOR = [
  "button:not(:disabled)",
  "[href]",
  "input:not(:disabled)",
  "select:not(:disabled)",
  "textarea:not(:disabled)",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

function formatKey(dateKey: string): string {
  const parts = parseDateKey(dateKey);
  if (!parts) return "";
  return new Intl.DateTimeFormat(languageLocale(storedLanguage()), { weekday: "short", month: "short", day: "numeric", year: "numeric" })
    .format(new Date(parts.year, parts.month - 1, parts.day));
}

function monthLabelFor(year: number, month: number): string {
  return new Intl.DateTimeFormat(languageLocale(storedLanguage()), { month: "long", year: "numeric" })
    .format(new Date(year, month - 1, 1));
}

/**
 * Calendar date picker matching the app design, replacing the native
 * browser picker. Desktop: popover anchored to the field. Mobile:
 * bottom sheet (see .date-picker-popover in mobile.css). The stored
 * value stays a local "YYYY-MM-DD" key, exactly as before.
 *
 * While open it behaves as a modal dialog: focus starts on the selected
 * day (else today), Tab/Shift+Tab cycle only through the dialog's
 * controls, Escape closes, and every close path returns focus to the
 * trigger. Inside the grid a roving tabindex keeps one day in the tab
 * order; arrow keys move by day/week, Home/End to the week edges, and
 * PageUp/PageDown by month (Shift for a year).
 */
export default function DateField({ value, onChange, ariaLabel, placeholder = "Pick a date", min, allowClear, className }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const today = todayDateKey();
  const initial = parseDateKey(value) || parseDateKey(today)!;
  const [view, setView] = useState({ year: initial.year, month: initial.month });
  const [focusedKey, setFocusedKey] = useState(() => initialFocusedDateKey(value, today, min));
  const [pendingFocusKey, setPendingFocusKey] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<{ left: number; top: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  function openPicker() {
    const startKey = initialFocusedDateKey(value, todayDateKey(), min);
    const start = parseDateKey(startKey)!;
    setView({ year: start.year, month: start.month });
    setFocusedKey(startKey);
    setPendingFocusKey(startKey);
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 308;
      const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
      const below = rect.bottom + 8;
      const top = below + 380 > window.innerHeight ? Math.max(8, rect.top - 388) : below;
      setAnchor({ left, top, width });
    }
    setOpen(true);
  }

  // Every close path funnels through here so focus always returns to the
  // trigger instead of being dropped on <body> when the portal unmounts.
  function closePicker() {
    setOpen(false);
    setPendingFocusKey(null);
    const trigger = triggerRef.current;
    if (trigger && trigger.isConnected) trigger.focus();
  }

  function pick(dateKey: string) {
    onChange(dateKey);
    closePicker();
  }

  // Move the view by whole months (header buttons). The roving focus day
  // follows into the new month so Tabbing into the grid lands there,
  // but DOM focus stays on the button the user is operating.
  function shiftView(delta: number) {
    setView(current => shiftMonth(current.year, current.month, delta));
    setFocusedKey(current => {
      const moved = addMonthsToDateKey(current, delta);
      if (!moved) return current;
      return min && isBeforeDateKey(moved, min) ? min : moved;
    });
  }

  // Focus the day keyboard navigation (or opening) asked for, once the
  // grid for its month has rendered.
  useEffect(() => {
    if (!open || !pendingFocusKey) return;
    const target = popoverRef.current?.querySelector<HTMLElement>(
      `[data-date-key='${pendingFocusKey}']:not(:disabled)`,
    ) || popoverRef.current?.querySelector<HTMLElement>(".date-picker-day:not(:disabled)");
    target?.focus();
    setPendingFocusKey(null);
  }, [open, pendingFocusKey, view]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      closePicker();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Close only the picker, not any dialog hosting the field.
        event.preventDefault();
        event.stopPropagation();
        closePicker();
        return;
      }
      if (event.key !== "Tab") return;
      const popover = popoverRef.current;
      if (!popover) return;
      const focusables = Array.from(popover.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0);
      const currentIndex = focusables.indexOf(document.activeElement as HTMLElement);
      const targetIndex = nextTrapIndex(focusables.length, currentIndex, event.shiftKey);
      if (targetIndex < 0) return;
      event.preventDefault();
      event.stopPropagation();
      focusables[targetIndex].focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    // Capture phase: the trap must win over handlers behind the modal.
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
    // closePicker only touches refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function onGridKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const dayElement = (event.target as HTMLElement).closest<HTMLElement>("[data-date-key]");
    const currentKey = dayElement?.dataset.dateKey;
    if (!currentKey) return;
    const targetKey = keyboardTargetDateKey(currentKey, event.key, { shiftKey: event.shiftKey, min });
    if (!targetKey) return;
    event.preventDefault();
    const target = parseDateKey(targetKey)!;
    setFocusedKey(targetKey);
    setView({ year: target.year, month: target.month });
    setPendingFocusKey(targetKey);
  }

  const cells = buildCalendarGrid(view.year, view.month);
  const monthLabel = monthLabelFor(view.year, view.month);
  const previousMonth = shiftMonth(view.year, view.month, -1);
  const nextMonth = shiftMonth(view.year, view.month, 1);
  // Exactly one day is tabbable (roving tabindex). If the roving day is
  // disabled or outside the rendered grid, the first enabled day is.
  const focusedCellEnabled = cells.some(
    cell => cell.dateKey === focusedKey && !(min && isBeforeDateKey(cell.dateKey, min)),
  );
  const tabbableKey = focusedCellEnabled
    ? focusedKey
    : cells.find(cell => !(min && isBeforeDateKey(cell.dateKey, min)))?.dateKey;

  return (
    <span className={`date-field ${className || ""}`}>
      <button
        type="button"
        ref={triggerRef}
        className={`date-field-trigger ${value ? "" : "is-empty"}`}
        aria-label={value ? `${ariaLabel}, ${formatKey(value)}` : ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => (open ? closePicker() : openPicker())}
      >
        <CalendarDays size={15} aria-hidden="true" />
        <span>{value ? formatKey(value) : placeholder}</span>
        <ChevronRight size={14} className="date-field-chevron" aria-hidden="true" />
      </button>
      {open && createPortal(
        <div className="date-picker-backdrop" onPointerDown={closePicker}>
          <div
            ref={popoverRef}
            id={popoverId}
            className="date-picker-popover"
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            style={anchor ? { left: anchor.left, top: anchor.top, width: anchor.width } : undefined}
            onPointerDown={event => event.stopPropagation()}
          >
            <div className="date-picker-head">
              <button type="button" className="icon-button"
                aria-label={`Previous month, ${monthLabelFor(previousMonth.year, previousMonth.month)}`}
                onClick={() => shiftView(-1)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <strong aria-live="polite">{monthLabel}</strong>
              <button type="button" className="icon-button"
                aria-label={`Next month, ${monthLabelFor(nextMonth.year, nextMonth.month)}`}
                onClick={() => shiftView(1)}>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="date-picker-weekdays" aria-hidden="true">
              {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
            </div>
            <div className="date-picker-grid" role="grid" aria-label={monthLabel} onKeyDown={onGridKeyDown}>
              {cells.map(cell => {
                const disabled = Boolean(min && isBeforeDateKey(cell.dateKey, min));
                const selected = cell.dateKey === value;
                const isToday = cell.dateKey === today;
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    role="gridcell"
                    aria-selected={selected}
                    aria-current={isToday ? "date" : undefined}
                    aria-label={`${formatKey(cell.dateKey)}${isToday ? ", today" : ""}`}
                    data-date-key={cell.dateKey}
                    tabIndex={cell.dateKey === tabbableKey ? 0 : -1}
                    className={`date-picker-day ${cell.inMonth ? "" : "is-outside"} ${selected ? "is-selected" : ""} ${isToday ? "is-today" : ""}`}
                    disabled={disabled}
                    onFocus={() => setFocusedKey(cell.dateKey)}
                    onClick={() => pick(cell.dateKey)}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
            <div className="date-picker-foot">
              <button type="button" className="text-button" disabled={Boolean(min && isBeforeDateKey(today, min))}
                aria-label={`Today, ${formatKey(today)}`}
                onClick={() => pick(today)}>
                Today
              </button>
              <span className="date-picker-foot-spacer" />
              {allowClear && value && (
                <button type="button" className="text-button" aria-label="Clear date" onClick={() => pick("")}>Clear</button>
              )}
              <button type="button" className="text-button" aria-label="Cancel" onClick={closePicker}>
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}
