import { useCallback, useEffect, useRef, useState } from "react";
import type { ElementType, TouchEvent as ReactTouchEvent } from "react";
import {
  ArrowLeft, ArrowRight, BarChart3, CalendarDays, CheckCircle2,
  GraduationCap, MessageSquare, Music, PictureInPicture2, Target,
} from "lucide-react";
import {
  TOUR_STEP_IDS, clampTourStep, markTourSeen, resolveTourSwipe,
} from "../engine/app-tour.js";
import type { TourStepId } from "../engine/app-tour.js";

// Android first-run tutorial: a swipeable bottom-sheet tour of the app.
//
// Integration (parent owns App.tsx / main.tsx):
//   import { AppTour } from "./features/AppTour";
//   import { shouldShowTour } from "./engine/app-tour.js";
//   import "./styles/app-tour.css";            // once, after mobile.css
//   const [tourOpen, setTourOpen] = useState(() => shouldShowTour());
//   <AppTour open={tourOpen} onClose={() => setTourOpen(false)} />
//
// shouldShowTour() is Android-only and one-time, so desktop never
// auto-shows it. The component itself is platform-agnostic: opening it
// manually (e.g. "Replay tour" in Settings) works anywhere.
// Finishing, skipping, or pressing Escape records the tour as seen
// (markTourSeen) before onClose fires, so the parent only flips state.

export interface AppTourProps {
  open: boolean;
  onClose: () => void;
}

interface TourStep {
  id: TourStepId;
  icon: ElementType;
  accent?: "mint" | "violet" | "amber" | "blue";
  eyebrow: string;
  title: string;
  body: string;
  hint?: string;
}

// Copy mirrors the real feature names in App.tsx / StudyAI.tsx /
// AmbiencePlayer.tsx. Keep ids in TOUR_STEP_IDS order.
const STEPS: TourStep[] = [
  {
    id: "welcome",
    icon: GraduationCap,
    eyebrow: "Welcome",
    title: "Welcome to StudyFlow",
    body: "Plan your study, focus in timed sessions, and watch your progress add up. Everything works offline and your data stays on this device.",
    hint: "Swipe, or tap Next, for a quick tour.",
  },
  {
    id: "focus-room",
    icon: Target,
    eyebrow: "Focus room",
    title: "Focus, one session at a time",
    body: "Pick a task and start the timer. Choose Pomodoro, Deep work, or open-ended Flowtime, set your session length, and take proper breaks in between.",
    hint: "Find it in the bottom bar: Focus.",
  },
  {
    id: "planner-tasks",
    icon: CalendarDays,
    eyebrow: "Planner & tasks",
    title: "A plan that fits your day",
    body: "Add your tasks and subjects, then let the Study planner build a realistic schedule around your available hours. You approve every plan before it is saved — nothing is overwritten silently.",
    hint: "Planner and Tasks are in the bottom bar.",
  },
  {
    id: "ai",
    icon: MessageSquare,
    accent: "violet",
    eyebrow: "AI chat & translator",
    title: "Help when you get stuck",
    body: "AI chat explains topics and answers questions, and the translator in the Focus room flips study notes between English and Arabic without breaking your session.",
    hint: "Add your Gemini API key in Settings to switch AI on. The key is kept in memory for this session only, so you re-enter it after restarting the app.",
  },
  {
    id: "statistics",
    icon: BarChart3,
    accent: "blue",
    eyebrow: "Statistics",
    title: "See your rhythm",
    body: "Statistics shows your focus time, weekly comparison, streaks, and a 12-week rhythm map, so you can spot your best study days at a glance.",
    hint: "Open it from More → Statistics.",
  },
  {
    id: "ambience",
    icon: Music,
    accent: "amber",
    eyebrow: "Ambience & My music",
    title: "Set the atmosphere",
    body: "In the Focus room, play generated soundscapes like rain, or your own songs from My music. Only one source plays at a time, and no streaming is needed.",
    hint: "Add your songs in Settings → My music.",
  },
  {
    id: "mini-widgets",
    icon: PictureInPicture2,
    accent: "violet",
    eyebrow: "Mini widgets",
    title: "Timer and translator, floating",
    body: "Tap Mini timer in the Focus room to keep a small floating timer and translator on screen while you work. Drag them anywhere; tap again to close both.",
  },
  {
    id: "done",
    icon: CheckCircle2,
    eyebrow: "You're set",
    title: "That's the tour",
    body: "Start with one task and one focus session — StudyFlow handles the rest. Everything else can wait until you need it.",
    hint: "Good luck, and happy studying.",
  },
];

export function AppTour({ open, onClose }: AppTourProps) {
  const [step, setStep] = useState(0);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const lastStep = STEPS.length - 1;
  const current = STEPS[clampTourStep(step)];

  const finish = useCallback(() => {
    markTourSeen();
    onCloseRef.current();
  }, []);

  const goTo = useCallback((index: number) => {
    setStep(clampTourStep(index));
  }, []);

  // Every opening starts from Welcome (first run and manual replay alike).
  useEffect(() => {
    if (open) setStep(0);
  }, [open ]);

  // Dialog behaviour, mirroring useDialogFocus in App.tsx: focus moves
  // inside on open, Tab is trapped, Escape closes (= skip), arrow keys
  // move between steps, focus returns to the opener on close.
  useEffect(() => {
    if (!open) return;
    const container = cardRef.current;
    const returnFocus =
      container && !container.contains(document.activeElement)
        ? (document.activeElement as HTMLElement | null)
        : null;
    nextRef.current?.focus();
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
        setStep((value) => clampTourStep(value + 1));
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        setStep((value) => clampTourStep(value - 1));
      } else if (event.key === "Tab" && container) {
        const items = focusable();
        if (!items.length) {
          event.preventDefault();
          container.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (!container.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (container && !container.contains(event.target as Node)) {
        (focusable()[0] || container).focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocusIn, true);
      if (returnFocus?.isConnected && typeof returnFocus.focus === "function") {
        returnFocus.focus();
      }
    };
  }, [open, finish]);

  if (!open) return null;

  const onTouchStart = (event: ReactTouchEvent) => {
    const touch = event.changedTouches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const onTouchEnd = (event: ReactTouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    const delta = resolveTourSwipe(touch.clientX - start.x, touch.clientY - start.y);
    if (delta !== 0) goTo(step + delta);
  };

  const isLast = step === lastStep;

  return (
    <div className="app-tour-backdrop">
      <div
        ref={cardRef}
        className="app-tour-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-tour-title"
        aria-describedby="app-tour-body"
        tabIndex={-1}
      >
        <div className="app-tour-topbar">
          <span className="app-tour-count" aria-hidden="true">
            {step + 1} / {STEPS.length}
          </span>
          {!isLast && (
            <button type="button" className="app-tour-skip" onClick={finish}>
              Skip tour
            </button>
          )}
        </div>

        <div
          className="app-tour-viewport"
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onTouchCancel={() => { touchStartRef.current = null; }}
        >
          <div
            className="app-tour-track"
            style={{ transform: `translateX(-${step * 100}%)` }}
          >
            {STEPS.map((item, index) => {
              const Icon = item.icon;
              const active = index === step;
              return (
                <section
                  key={item.id}
                  className="app-tour-slide"
                  data-accent={item.accent ?? "mint"}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${index + 1} of ${STEPS.length}: ${item.title}`}
                  aria-hidden={!active}
                >
                  <div className="app-tour-icon" aria-hidden="true">
                    <Icon size={44} strokeWidth={1.6} />
                  </div>
                  <p className="app-tour-eyebrow">{item.eyebrow}</p>
                  {/* Only the visible slide carries the dialog's label ids. */}
                  <h2
                    className="app-tour-title"
                    id={active ? "app-tour-title" : undefined}
                  >
                    {item.title}
                  </h2>
                  <p
                    className="app-tour-body"
                    id={active ? "app-tour-body" : undefined}
                  >
                    {item.body}
                  </p>
                  {item.hint && <p className="app-tour-hint">{item.hint}</p>}
                </section>
              );
            })}
          </div>
        </div>

        <p className="app-tour-live" role="status" aria-live="polite">
          Step {step + 1} of {STEPS.length}: {current.title}
        </p>

        <div className="app-tour-dots" role="group" aria-label="Tour progress">
          {TOUR_STEP_IDS.map((id, index) => (
            <button
              key={id}
              type="button"
              className={`app-tour-dot${index === step ? " active" : ""}`}
              aria-label={`Go to step ${index + 1}: ${STEPS[index].title}`}
              aria-current={index === step ? "step" : undefined}
              onClick={() => goTo(index)}
            />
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
            {isLast ? "Start studying" : step === 0 ? "Get started" : "Next"}
            {!isLast && <ArrowRight size={18} aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>
  );
}

export default AppTour;
