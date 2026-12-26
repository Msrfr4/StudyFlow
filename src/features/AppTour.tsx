import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ElementType } from "react";
import {
  ArrowLeft, ArrowRight, BarChart3, CalendarDays, CheckCircle2,
  Languages, ListChecks, MessageSquare, MoreHorizontal, Music,
  SlidersHorizontal, Sparkles, Target, Timer, Zap,
} from "lucide-react";
import {
  TOUR_STEPS, clampTourStep, computeSpotlightLayout, markTourSeen,
} from "../engine/app-tour.js";
import type { TourPage, TourRect } from "../engine/app-tour.js";

// Spotlight guided tour: walks the real app page by page. Each step
// navigates to its page (via onNavigate), dims everything except the
// step's real UI element (found by its data-tour attribute), rings it,
// and floats a thought-bubble explanation with a tail aimed at it.
//
// Integration (App.tsx):
//   const [tourOpen, setTourOpen] = useState(() => shouldShowTour());
//   <AppTour open={tourOpen} onClose={() => setTourOpen(false)}
//            onNavigate={(page) => setPage(page)} />
// shouldShowTour() auto-shows once per tour version on Android/phone
// only; desktop never auto-shows. Opening manually (More -> App tour,
// Settings -> App tour) replays anywhere. Finishing, skipping, or
// Escape records the tour as seen before onClose fires.

export interface AppTourProps {
  open: boolean;
  onClose: () => void;
  onNavigate?: (page: TourPage) => void;
}

interface TourStepCopy {
  icon: ElementType;
  accent?: "mint" | "violet" | "amber" | "blue";
  eyebrow: string;
  title: string;
  body: string;
  hint?: string;
}

// Copy keyed by engine step id; order/pages/targets live in
// TOUR_STEPS (engine/app-tour.js). Names mirror the real UI labels.
const STEP_COPY: Record<string, TourStepCopy> = {
  "home-up-next": {
    icon: Zap,
    eyebrow: "Home",
    title: "Your next step, up front",
    body: "Home leads with Up Next: the session or task that matters now. Tap Start focus and you are straight into the Focus room with that task loaded.",
    hint: "Nothing scheduled yet? Plan today sends you to the Planner.",
  },
  "planner-build": {
    icon: Sparkles,
    eyebrow: "Planner",
    title: "Build a plan that fits",
    body: "Build this day's plan (or this week's) places focus sessions around your available hours, lectures, and locked events. You review and approve the proposal before anything is saved.",
    hint: "Nothing is overwritten silently — Discard keeps your calendar as it was.",
  },
  "tasks-add": {
    icon: ListChecks,
    eyebrow: "Tasks",
    title: "Capture the work",
    body: "New task adds work with a subject, due date, priority, and estimate. Break big tasks into small steps so starting feels easy.",
  },
  "tasks-filter": {
    icon: CalendarDays,
    eyebrow: "Tasks",
    title: "See only what matters now",
    body: "Filter between Today, Upcoming, and All, or search by task or subject. Today keeps the list short and honest.",
  },
  "focus-timer": {
    icon: Timer,
    eyebrow: "Focus room",
    title: "One session at a time",
    body: "This is your timer. Pick a task below it, press Start focusing, and let the ring count you down. Pausing, finishing, and discarding are always one tap away.",
    hint: "Finished sessions are saved locally and feed your Statistics.",
  },
  "focus-lengths": {
    icon: Target,
    eyebrow: "Focus room",
    title: "Modes and session lengths",
    body: "Choose Pomodoro, Deep work, open-ended Flowtime, or a break — then set the session length with a preset or a custom number of minutes.",
    hint: "Flowtime has no countdown; it suggests a break when you stop.",
  },
  "focus-translator": {
    icon: Languages,
    accent: "violet",
    eyebrow: "Focus room",
    title: "Translate without leaving focus",
    body: "The AI translator flips study notes between English and Arabic (and more) right here, so a hard paragraph never breaks your session.",
    hint: "It uses your Gemini API key from Settings — see the AI chat step.",
  },
  "focus-ambience": {
    icon: Music,
    accent: "amber",
    eyebrow: "Focus room",
    title: "Set the atmosphere",
    body: "Play generated soundscapes like rain, or your own songs from My music. Only one source plays at a time and no streaming is needed.",
    hint: "Add your songs in Settings → My music.",
  },
  "ai-chat": {
    icon: MessageSquare,
    accent: "violet",
    eyebrow: "AI chat",
    title: "Help when you get stuck",
    body: "Ask for explanations, worked examples, quizzes, or summaries — in Arabic or English. Type below and send.",
    hint: "AI needs your Gemini API key: add it in Settings → Gemini AI. The key is kept in memory for this session only, so you re-enter it after restarting the app.",
  },
  statistics: {
    icon: BarChart3,
    accent: "blue",
    eyebrow: "Statistics",
    title: "See your rhythm",
    body: "Focus time, tasks completed, weekly comparison, streaks, and a 12-week rhythm map — patterns from your real recorded sessions, not judgement.",
    hint: "On mobile it lives under More → Statistics.",
  },
  "more-settings": {
    icon: MoreHorizontal,
    eyebrow: "More",
    title: "Everything else lives here",
    body: "More holds Calendar, Exams & deadlines, Statistics, Subjects, Profile & connections, Settings — and App tour, so you can replay this walkthrough any time.",
    hint: "On desktop these live in the sidebar instead.",
  },
  "settings-replay": {
    icon: SlidersHorizontal,
    eyebrow: "Settings",
    title: "Make StudyFlow yours",
    body: "Settings holds your study preferences, available hours, theme, Gemini API key, My music, and workspace backup. Your data stays on this device.",
    hint: "Replay this tour any time from More → App tour, or right here.",
  },
};

interface SafeInsets { top: number; right: number; bottom: number; left: number }

function measureSafeInsets(): SafeInsets {
  // env() values are not readable directly; probe with a throwaway
  // element whose padding is exactly the safe-area insets.
  try {
    const probe = document.createElement("div");
    probe.style.cssText =
      "position:fixed;visibility:hidden;pointer-events:none;" +
      "padding:env(safe-area-inset-top) env(safe-area-inset-right) " +
      "env(safe-area-inset-bottom) env(safe-area-inset-left)";
    document.body.appendChild(probe);
    const style = getComputedStyle(probe);
    const insets = {
      top: parseFloat(style.paddingTop) || 0,
      right: parseFloat(style.paddingRight) || 0,
      bottom: parseFloat(style.paddingBottom) || 0,
      left: parseFloat(style.paddingLeft) || 0,
    };
    probe.remove();
    return insets;
  } catch {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
}

function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden";
}

function findTarget(stepIndex: number): Element | null {
  const def = TOUR_STEPS[stepIndex];
  if (!def) return null;
  for (const name of [def.target, def.fallbackTarget]) {
    if (!name) continue;
    const candidates = document.querySelectorAll(`[data-tour="${name}"]`);
    for (const el of candidates) {
      if (isVisible(el)) return el;
    }
  }
  return null;
}

const sameRect = (a: TourRect | null | undefined, b: TourRect | null) =>
  a === b ||
  (a != null && b != null &&
    Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

export function AppTour({ open, onClose, onNavigate }: AppTourProps) {
  const [step, setStep] = useState(0);
  // undefined = still locating this step's element; null = not found
  // (bubble centers without a ring rather than pointing at nothing).
  const [targetRect, setTargetRect] = useState<TourRect | null | undefined>(undefined);
  const [bubbleSize, setBubbleSize] = useState({ width: 360, height: 300 });
  const [viewport, setViewport] = useState(() => ({
    width: typeof window === "undefined" ? 0 : window.innerWidth,
    height: typeof window === "undefined" ? 0 : window.innerHeight,
  }));
  const [reservedBottom, setReservedBottom] = useState(0);
  const [safeInsets, setSafeInsets] = useState<SafeInsets>({ top: 0, right: 0, bottom: 0, left: 0 });

  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const stepRef = useRef(0);
  const openRef = useRef(open);
  openRef.current = open;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;
  const scrolledForRef = useRef<string>("");
  const openCountRef = useRef(0);
  const measureFrameRef = useRef(0);

  const lastStep = TOUR_STEPS.length - 1;
  const def = TOUR_STEPS[clampTourStep(step)];
  const copy = STEP_COPY[def.id] ?? STEP_COPY["home-up-next"];
  const isLast = step === lastStep;

  const finish = useCallback(() => {
    markTourSeen();
    onCloseRef.current();
  }, []);

  // Measure the current step's element, the bottom nav (bubble must
  // not cover it), and the viewport. Safe-area insets only change on
  // resize/orientation, so they are refreshed there, not here.
  const measure = useCallback(() => {
    if (!openRef.current) return;
    const el = findTarget(stepRef.current);
    const rect = el?.getBoundingClientRect();
    const next: TourRect | null = rect
      ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
      : null;
    setTargetRect((prev) => (sameRect(prev, next) ? prev : next));

    const nav = document.querySelector(".bottom-nav");
    let reserved = 0;
    if (nav && isVisible(nav)) {
      const navRect = nav.getBoundingClientRect();
      if (navRect.top > window.innerHeight / 2) {
        reserved = Math.max(0, window.innerHeight - navRect.top);
      }
    }
    setReservedBottom((prev) => (Math.abs(prev - reserved) < 0.5 ? prev : reserved));
    setViewport((prev) =>
      prev.width === window.innerWidth && prev.height === window.innerHeight
        ? prev
        : { width: window.innerWidth, height: window.innerHeight },
    );
  }, []);

  const scheduleMeasure = useCallback(() => {
    if (measureFrameRef.current) return;
    measureFrameRef.current = requestAnimationFrame(() => {
      measureFrameRef.current = 0;
      measure();
    });
  }, [measure]);

  // After navigating to a step's page: wait for it to render, scroll
  // the target into view once, then keep measuring as it settles.
  const locate = useCallback((stepIndex: number) => {
    const token = `${openCountRef.current}:${stepIndex}`;
    const attempt = (final: boolean) => {
      if (!openRef.current || stepRef.current !== stepIndex) return;
      const el = findTarget(stepIndex);
      if (!el) {
        if (final) setTargetRect(null);
        return;
      }
      if (scrolledForRef.current !== token) {
        scrolledForRef.current = token;
        const rect = el.getBoundingClientRect();
        const fullyVisible =
          rect.top >= 8 && rect.left >= 0 &&
          rect.bottom <= window.innerHeight - 8 &&
          rect.right <= window.innerWidth;
        if (!fullyVisible) {
          const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
          el.scrollIntoView({ block: "center", inline: "nearest", behavior: reduced ? "auto" : "smooth" });
        }
      }
      measure();
    };
    requestAnimationFrame(() => requestAnimationFrame(() => attempt(false)));
    window.setTimeout(() => attempt(false), 140);
    window.setTimeout(() => attempt(false), 380);
    window.setTimeout(() => attempt(true), 900);
  }, [measure]);

  const goTo = useCallback((index: number) => {
    const next = clampTourStep(index);
    stepRef.current = next;
    setStep(next);
    setTargetRect(undefined);
    onNavigateRef.current?.(TOUR_STEPS[next].page);
    locate(next);
  }, [locate]);

  // Every opening starts on the first page (Home), first run and
  // manual replay alike.
  useEffect(() => {
    if (!open) return;
    openCountRef.current += 1;
    setSafeInsets(measureSafeInsets());
    goTo(0);
    // goTo is stable; re-running on identity change would restart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ]);

  // Keep the ring glued to the element while the page scrolls under
  // it, and recompute on resize / orientation / visual-viewport
  // changes (rotation, keyboard, browser chrome showing/hiding).
  useEffect(() => {
    if (!open) return;
    const onResize = () => {
      setSafeInsets(measureSafeInsets());
      scheduleMeasure();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    document.addEventListener("scroll", scheduleMeasure, true);
    const vv = window.visualViewport;
    vv?.addEventListener("resize", onResize);
    vv?.addEventListener("scroll", scheduleMeasure);
    // Layout shifts that fire no event (async content, fonts) are
    // caught by a light poll while the tour is open.
    const poll = window.setInterval(measure, 450);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      document.removeEventListener("scroll", scheduleMeasure, true);
      vv?.removeEventListener("resize", onResize);
      vv?.removeEventListener("scroll", scheduleMeasure);
      window.clearInterval(poll);
      if (measureFrameRef.current) cancelAnimationFrame(measureFrameRef.current);
      measureFrameRef.current = 0;
    };
  }, [open, measure, scheduleMeasure]);

  // Bubble natural size drives placement; re-measure per step (copy
  // length changes) and whenever its box resizes.
  useEffect(() => {
    if (!open) return;
    const read = () => {
      const bubble = bubbleRef.current;
      const content = contentRef.current;
      if (!bubble || !content) return;
      const width = bubble.offsetWidth;
      const height = content.scrollHeight;
      setBubbleSize((prev) =>
        Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
          ? prev
          : { width, height },
      );
    };
    const frame = requestAnimationFrame(read);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null;
    if (observer && contentRef.current) observer.observe(contentRef.current);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [open, step, viewport.width]);

  // Dialog behaviour, mirroring useDialogFocus in App.tsx: focus moves
  // inside on open and on each step, Tab is trapped, Escape closes
  // (= skip), arrow keys move between steps, focus returns to the
  // opener on close.
  useEffect(() => {
    if (!open) return;
    const container = bubbleRef.current;
    const returnFocus =
      container && !container.contains(document.activeElement)
        ? (document.activeElement as HTMLElement | null)
        : null;
    nextRef.current?.focus({ preventScroll: true });
    const focusable = () =>
      container
        ? Array.from(
            container.querySelectorAll<HTMLElement>(
              'button:not([disabled]),[href],[tabindex]:not([tabindex="-1"])',
            ),
          ).filter((el) => el.offsetParent !== null)
        : [];
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (stepRef.current < TOUR_STEPS.length - 1) goTo(stepRef.current + 1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        if (stepRef.current > 0) goTo(stepRef.current - 1);
      } else if (event.key === "Tab" && container) {
        const items = focusable();
        if (!items.length) {
          event.preventDefault();
          container.focus({ preventScroll: true });
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (!container.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus({ preventScroll: true });
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus({ preventScroll: true });
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (container && !container.contains(event.target as Node)) {
        (focusable()[0] || container).focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocusIn, true);
      if (returnFocus?.isConnected && typeof returnFocus.focus === "function") {
        returnFocus.focus({ preventScroll: true });
      }
    };
  }, [open, finish, goTo]);

  // Move focus to Next on each step so keyboard/SR users land on the
  // primary action and hear the new step announced.
  useEffect(() => {
    if (!open) return;
    if (contentRef.current) contentRef.current.scrollTop = 0;
    nextRef.current?.focus({ preventScroll: true });
  }, [open, step]);

  const layout = useMemo(
    () =>
      computeSpotlightLayout({
        targetRect: targetRect ?? null,
        bubbleSize,
        viewport,
        safeInsets,
        reservedBottom,
      }),
    [targetRect, bubbleSize, viewport, safeInsets, reservedBottom],
  );

  if (!open) return null;

  const Icon = copy.icon;
  const spot = layout.spotlight;
  const locating = targetRect === undefined;
  const bubbleStyle = {
    left: layout.bubble.left,
    top: layout.bubble.top,
    width: layout.bubble.width,
    maxHeight: layout.maxBubbleHeight || undefined,
    visibility: locating ? "hidden" : "visible",
    "--tour-tail-offset": `${layout.tailOffset}px`,
  } as CSSProperties;

  return (
    <div className="app-tour-overlay">
      {/* Dim everything except the spotlight cutout. */}
      {spot ? (
        <>
          <div className="app-tour-dim" style={{ left: 0, top: 0, width: "100%", height: spot.top }} />
          <div className="app-tour-dim" style={{ left: 0, top: spot.top + spot.height, width: "100%", bottom: 0 }} />
          <div className="app-tour-dim" style={{ left: 0, top: spot.top, width: spot.left, height: spot.height }} />
          <div className="app-tour-dim" style={{ left: spot.left + spot.width, top: spot.top, right: 0, height: spot.height }} />
          <div
            className="app-tour-ring"
            aria-hidden="true"
            style={{ left: spot.left, top: spot.top, width: spot.width, height: spot.height }}
          />
        </>
      ) : (
        <div className="app-tour-dim" style={{ inset: 0 }} />
      )}

      <div
        ref={bubbleRef}
        className="app-tour-bubble"
        data-placement={layout.placement}
        data-accent={copy.accent ?? "mint"}
        style={bubbleStyle}
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-tour-title"
        aria-describedby="app-tour-body"
        tabIndex={-1}
      >
        <span className="app-tour-tail" aria-hidden="true" />
        <span className="app-tour-thought-dot" aria-hidden="true" />
        <div ref={contentRef} className="app-tour-bubble-scroll">
          <div className="app-tour-topbar">
            <span className="app-tour-count" aria-hidden="true">
              Step {step + 1} of {TOUR_STEPS.length}
            </span>
            {!isLast && (
              <button type="button" className="app-tour-skip" onClick={finish}>
                Skip tour
              </button>
            )}
          </div>

          <div className="app-tour-heading">
            <span className="app-tour-icon" aria-hidden="true">
              <Icon size={22} strokeWidth={1.8} />
            </span>
            <div>
              <p className="app-tour-eyebrow">{copy.eyebrow}</p>
              <h2 className="app-tour-title" id="app-tour-title">{copy.title}</h2>
            </div>
          </div>
          <p className="app-tour-body" id="app-tour-body">{copy.body}</p>
          {copy.hint && <p className="app-tour-hint">{copy.hint}</p>}

          <p className="app-tour-live" role="status" aria-live="polite">
            Step {step + 1} of {TOUR_STEPS.length}: {copy.title}
          </p>

          <div
            className="app-tour-progress"
            role="progressbar"
            aria-label="Tour progress"
            aria-valuemin={1}
            aria-valuemax={TOUR_STEPS.length}
            aria-valuenow={step + 1}
          >
            <span style={{ width: `${((step + 1) / TOUR_STEPS.length) * 100}%` }} />
          </div>
          <div className="app-tour-dots" aria-hidden="true">
            {TOUR_STEPS.map((item, index) => (
              <span key={item.id} className={index === step ? "active" : index < step ? "done" : ""} />
            ))}
          </div>

          <div className="app-tour-actions">
            <button
              type="button"
              className="app-tour-back"
              onClick={() => goTo(step - 1)}
              disabled={step === 0}
              aria-label="Back to previous step"
            >
              <ArrowLeft size={18} aria-hidden="true" /> Back
            </button>
            <button
              ref={nextRef}
              type="button"
              className="app-tour-next"
              onClick={() => (isLast ? finish() : goTo(step + 1))}
            >
              {isLast ? (
                <>Done <CheckCircle2 size={18} aria-hidden="true" /></>
              ) : (
                <>Next <ArrowRight size={18} aria-hidden="true" /></>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AppTour;
