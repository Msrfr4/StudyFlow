import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { buildCalendarGrid, isBeforeDateKey, parseDateKey, shiftMonth, todayDateKey } from "../engine/date-picker.js";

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

function formatKey(dateKey: string): string {
  const parts = parseDateKey(dateKey);
  if (!parts) return "";
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
    .format(new Date(parts.year, parts.month - 1, parts.day));
}

/**
 * Calendar date picker matching the app design, replacing the native
 * browser picker. Desktop: popover anchored to the field. Mobile:
 * bottom sheet (see .date-picker-popover in mobile.css). The stored
 * value stays a local "YYYY-MM-DD" key, exactly as before.
 */
export default function DateField({ value, onChange, ariaLabel, placeholder = "Pick a date", min, allowClear, className }: DateFieldProps) {
  const [open, setOpen] = useState(false);
  const today = todayDateKey();
  const initial = parseDateKey(value) || parseDateKey(today)!;
  const [view, setView] = useState({ year: initial.year, month: initial.month });
  const [anchor, setAnchor] = useState<{ left: number; top: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  function openPicker() {
    const start = parseDateKey(value) || parseDateKey(todayDateKey())!;
    setView({ year: start.year, month: start.month });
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

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    // Move focus into the calendar: selected day, else today, else first day.
    const focusTarget = popoverRef.current?.querySelector<HTMLElement>("[data-autofocus='true']")
      || popoverRef.current?.querySelector<HTMLElement>(".date-picker-day:not(:disabled)");
    focusTarget?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function pick(dateKey: string) {
    onChange(dateKey);
    setOpen(false);
    triggerRef.current?.focus();
  }

  const cells = buildCalendarGrid(view.year, view.month);
  const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" })
    .format(new Date(view.year, view.month - 1, 1));

  return (
    <span className={`date-field ${className || ""}`}>
      <button
        type="button"
        ref={triggerRef}
        className={`date-field-trigger ${value ? "" : "is-empty"}`}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPicker())}
      >
        <CalendarDays size={15} />
        <span>{value ? formatKey(value) : placeholder}</span>
        <ChevronRight size={14} className="date-field-chevron" />
      </button>
      {open && createPortal(
        <div className="date-picker-backdrop" onPointerDown={() => setOpen(false)}>
          <div
            ref={popoverRef}
            className="date-picker-popover"
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            style={anchor ? { left: anchor.left, top: anchor.top, width: anchor.width } : undefined}
            onPointerDown={event => event.stopPropagation()}
          >
            <div className="date-picker-head">
              <button type="button" className="icon-button" aria-label="Previous month"
                onClick={() => setView(current => shiftMonth(current.year, current.month, -1))}>
                <ChevronLeft size={16} />
              </button>
              <strong>{monthLabel}</strong>
              <button type="button" className="icon-button" aria-label="Next month"
                onClick={() => setView(current => shiftMonth(current.year, current.month, 1))}>
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="date-picker-weekdays" aria-hidden="true">
              {WEEKDAYS.map(day => <span key={day}>{day}</span>)}
            </div>
            <div className="date-picker-grid" role="grid" aria-label={monthLabel}>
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
                    aria-label={formatKey(cell.dateKey)}
                    data-autofocus={selected || (!value && isToday) ? "true" : undefined}
                    className={`date-picker-day ${cell.inMonth ? "" : "is-outside"} ${selected ? "is-selected" : ""} ${isToday ? "is-today" : ""}`}
                    disabled={disabled}
                    onClick={() => pick(cell.dateKey)}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
            <div className="date-picker-foot">
              <button type="button" className="text-button" disabled={Boolean(min && isBeforeDateKey(today, min))}
                onClick={() => pick(today)}>
                Today
              </button>
              <span className="date-picker-foot-spacer" />
              {allowClear && value && (
                <button type="button" className="text-button" onClick={() => pick("")}>Clear</button>
              )}
              <button type="button" className="text-button" onClick={() => { setOpen(false); triggerRef.current?.focus(); }}>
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
