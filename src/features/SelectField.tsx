import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import {
  filterSelectOptions, nextSelectIndex, selectedSelectIndex, shouldShowSelectSearch,
} from "../engine/select-field.js";
import type { SelectOption } from "../engine/select-field.js";

export type { SelectOption };

type SelectFieldProps = {
  /** Current value — always a string, exactly like a native select. */
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** Accessible name, e.g. "Subject" or "Choose a task". */
  ariaLabel: string;
  /** Shown when the value matches no option (e.g. nothing chosen yet). */
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  /** Message when there are no options at all. */
  emptyText?: string;
};

/**
 * In-app picker replacing native select element (whose Android popup ignores
 * the app theme). Desktop: dropdown panel anchored to the field.
 * Mobile: bottom sheet (see .select-field-panel in mobile.css).
 * Values stay strings and onChange fires only on an actual change,
 * matching native select semantics.
 *
 * While open it behaves as a modal dialog: focus starts on the selected
 * option, Tab/Shift+Tab cycle only through the panel's controls,
 * Escape/backdrop close, and every close path returns focus to the
 * trigger. Arrow keys move through the options (wrapping), Home/End
 * jump to the edges, and long lists get a search box that filters by
 * label and sublabel.
 */
export default function SelectField({
  value, onChange, options, ariaLabel, placeholder = "Choose…",
  disabled, required, className, emptyText = "No options available",
}: SelectFieldProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [anchor, setAnchor] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const listboxId = useId();

  const selectedIndex = selectedSelectIndex(options, value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  // A stored value with no matching option (legacy data) still shows
  // itself rather than pretending nothing is chosen.
  const triggerLabel = selected ? selected.label : value || placeholder;
  const showSearch = shouldShowSelectSearch(options.length);
  const visibleOptions = useMemo(() => filterSelectOptions(options, query), [options, query]);

  function openPicker() {
    if (disabled) return;
    setQuery("");
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(Math.max(rect.width, 240), 400, window.innerWidth - 16);
      const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
      // Header + optional search + up to ~8 rows; flip above the field
      // when there is not enough room below it.
      const estimated = 64 + (showSearch ? 60 : 0) + Math.min(options.length, 8) * 54 + 16;
      const below = window.innerHeight - rect.bottom - 16;
      const above = rect.top - 16;
      if (below >= Math.min(estimated, 320) || below >= above) {
        setAnchor({ left, top: rect.bottom + 8, width, maxHeight: Math.max(180, below) });
      } else {
        const maxHeight = Math.max(180, above);
        setAnchor({ left, top: Math.max(8, rect.top - 8 - Math.min(estimated, maxHeight)), width, maxHeight });
      }
    }
    setOpen(true);
  }

  // Every close path funnels through here so focus always returns to the
  // trigger instead of being dropped on <body> when the portal unmounts.
  function closePicker() {
    setOpen(false);
    setQuery("");
    const trigger = triggerRef.current;
    if (trigger && trigger.isConnected && !trigger.disabled) trigger.focus();
  }

  function pick(option: SelectOption) {
    if (option.disabled) return;
    // Native select does not fire change when the same value is picked.
    if (option.value !== value) onChange(option.value);
    closePicker();
  }

  // Focus the active option once the panel has rendered, and keep it in
  // view inside the scrolling list.
  useEffect(() => {
    if (!open) return;
    const target = panelRef.current?.querySelector<HTMLElement>(`[data-select-index='${activeIndex}']`)
      || panelRef.current?.querySelector<HTMLElement>("[data-select-index]");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
    // Only on open: later activeIndex changes focus via the key handler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        // Close only the picker, not any dialog hosting the field.
        event.preventDefault();
        event.stopPropagation();
        closePicker();
        return;
      }
      if (event.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)"),
      ).filter(element => element.tabIndex >= 0 && element.getClientRects().length > 0);
      if (!focusables.length) return;
      const currentIndex = focusables.indexOf(document.activeElement as HTMLElement);
      const nextIndex = currentIndex < 0
        ? (event.shiftKey ? focusables.length - 1 : 0)
        : (currentIndex + (event.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
      event.preventDefault();
      event.stopPropagation();
      focusables[nextIndex].focus();
    }
    // Capture phase: the trap must win over handlers behind the modal.
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
    };
    // closePicker only touches refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function focusOption(index: number) {
    setActiveIndex(index);
    panelRef.current?.querySelector<HTMLElement>(`[data-select-index='${index}']`)
      ?.focus({ preventScroll: true });
    panelRef.current?.querySelector<HTMLElement>(`[data-select-index='${index}']`)
      ?.scrollIntoView({ block: "nearest" });
  }

  function onPanelKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const inSearch = event.target === searchRef.current;
    if (event.key === "Enter" && inSearch) {
      event.preventDefault();
      const option = visibleOptions[activeIndex] || visibleOptions[0];
      if (option) pick(option);
      return;
    }
    const next = nextSelectIndex(visibleOptions.length, activeIndex, event.key);
    if (next < 0) return;
    // Arrow keys in the search box move into/through the list instead
    // of moving the text cursor; Home/End keep editing the query.
    if (inSearch && (event.key === "Home" || event.key === "End")) return;
    event.preventDefault();
    focusOption(next);
  }

  function onQueryChange(nextQuery: string) {
    setQuery(nextQuery);
    // Keep the highlight on the first match so Enter picks predictably.
    setActiveIndex(0);
  }

  return (
    <span className={`select-field ${className || ""}`}>
      <button
        type="button"
        ref={triggerRef}
        data-no-translate-attrs={selected?.noTranslate || undefined}
        className={`select-field-trigger ${selected || value ? "" : "is-empty"}`}
        aria-label={selected ? `${ariaLabel}, ${selected.label}` : ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-required={required || undefined}
        disabled={disabled}
        onClick={() => (open ? closePicker() : openPicker())}
        onKeyDown={event => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            openPicker();
          }
        }}
      >
        <span className="select-field-value" data-no-translate={selected?.noTranslate || undefined} dir={selected?.noTranslate ? "auto" : undefined}>{triggerLabel}</span>
        <ChevronDown size={15} className="select-field-chevron" aria-hidden="true" />
      </button>
      {open && createPortal(
        <div className="select-field-backdrop" onPointerDown={closePicker}>
          <div
            ref={panelRef}
            id={panelId}
            className="select-field-panel"
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            style={anchor
              ? { left: anchor.left, top: anchor.top, width: anchor.width, maxHeight: anchor.maxHeight }
              : undefined}
            onPointerDown={event => event.stopPropagation()}
            onKeyDown={onPanelKeyDown}
          >
            <span className="select-field-grab" aria-hidden="true" />
            <div className="select-field-head">
              <strong>{ariaLabel}</strong>
              <button type="button" className="icon-button" aria-label={`Close ${ariaLabel}`} onClick={closePicker}>
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            {showSearch && (
              <div className="select-field-search">
                <Search size={15} aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  onChange={event => onQueryChange(event.target.value)}
                  placeholder={`Search ${ariaLabel.toLowerCase()}…`}
                  aria-label={`Search ${ariaLabel}`}
                  autoComplete="off"
                />
              </div>
            )}
            <div id={listboxId} className="select-field-list" role="listbox" aria-label={ariaLabel}>
              {visibleOptions.map((option, index) => {
                const isSelected = option.value === value;
                const groupHeader = option.group && option.group !== visibleOptions[index - 1]?.group
                  ? <div className="select-field-group" key={`group-${option.group}`}>{option.group}</div> : null;
                return (<>
                  {groupHeader}
                  <button
                    key={`${option.value}-${index}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-label={option.sublabel ? `${option.label}, ${option.sublabel}` : option.label}
                    data-no-translate-attrs={option.noTranslate || undefined}
                    data-select-index={index}
                    tabIndex={index === activeIndex ? 0 : -1}
                    className={`select-field-option ${isSelected ? "is-selected" : ""} ${index === activeIndex ? "is-active" : ""}`}
                    disabled={option.disabled}
                    onFocus={() => setActiveIndex(index)}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => pick(option)}
                  >
                    <span className="select-field-option-text">
                      <span className="select-field-option-label" data-no-translate={option.noTranslate || undefined} dir={option.noTranslate ? "auto" : undefined}>{option.label}</span>
                      {option.sublabel && <small data-no-translate={option.noTranslate || undefined} dir={option.noTranslate ? "auto" : undefined}>{option.sublabel}</small>}
                    </span>
                    {isSelected && <Check size={17} className="select-field-check" aria-hidden="true" />}
                  </button>
                </>);
              })}
              {!visibleOptions.length && (
                <p className="select-field-empty" role="status">
                  {options.length ? `No matches for “${query.trim()}”.` : emptyText}
                </p>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </span>
  );
}
