import { useEffect, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { GripHorizontal, X } from "lucide-react";
import { FocusTranslator, setSessionAI } from "./StudyAI";
import { createAiSessionTracker, normalizeAiSession } from "../engine/study-ai.js";
import { deriveMiniTimerState } from "../engine/mini-widgets.js";

// Native always-on-top mini windows (desktop). Each is its own Tauri window
// loading index.html?mini=timer|translator, so minimizing the main window
// leaves them floating above other apps. Timer state is pushed by the main
// window through Rust (event + stored snapshot); the Gemini key/model come
// from Rust in-memory session state (initial read + targeted change
// events, version-guarded) — never disk or localStorage.

interface MiniTimerState {
  remaining: number;
  elapsed: number;
  target: number;
  mode: string;
  running: boolean;
  complete: boolean;
  endsAt: number | null;
  sentAt: number;
  version: number;
}

const FALLBACK: MiniTimerState = { remaining: 25 * 60, elapsed: 0, target: 25 * 60, mode: "pomodoro", running: false, complete: false, endsAt: null, sentAt: 0, version: 0 };

function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  return `${hours > 0 ? `${hours}:` : ""}${mm}:${String(secs).padStart(2, "0")}`;
}

function parseState(raw: unknown): MiniTimerState | null {
  try {
    const value = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!value || typeof value !== "object") return null;
    const v = value as Record<string, unknown>;
    return {
      remaining: Number(v.remaining) || 0,
      elapsed: Number(v.elapsed) || 0,
      target: Number(v.target) || 0,
      mode: String(v.mode || "pomodoro"),
      running: v.running === true,
      complete: v.complete === true,
      endsAt: Number.isFinite(Number(v.endsAt)) && Number(v.endsAt) > 0 ? Number(v.endsAt) : null,
      sentAt: Number(v.sentAt) || 0,
      version: Number(v.version) || 0,
    };
  } catch { return null; }
}

async function startWindowDrag(event: ReactPointerEvent) {
  // Drag by the widget body/header, but never hijack interactive controls.
  if ((event.target as HTMLElement).closest("button, input, textarea, select, a")) return;
  try {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().startDragging();
  } catch { /* Browser preview: nothing to drag. */ }
}

async function closeMini(label: string) {
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("close_mini_window", { label });
  } catch {
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      await getCurrentWindow().close();
    } catch { /* Nothing else to try. */ }
  }
}

export function MiniTimerWindow() {
  const [snapshot, setSnapshot] = useState<MiniTimerState>(FALLBACK);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    // Subscribe BEFORE the initial read (same pattern as the translator):
    // a push landing during the read can no longer be overwritten by the
    // older stored snapshot, and the monotonic version drops anything stale.
    let appliedVersion = 0;
    const apply = (raw: unknown) => {
      const next = parseState(raw);
      if (!next || cancelled) return;
      if (next.version && next.version < appliedVersion) return;
      appliedVersion = Math.max(appliedVersion, next.version);
      setSnapshot(next);
      setNowMs(Date.now());
    };
    void (async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        const un = await listen<string>("mini-timer-state", event => apply(event.payload));
        if (cancelled) { un(); return; }
        unlisten = un;
        const { invoke } = await import("@tauri-apps/api/core");
        apply(await invoke<string>("get_mini_timer_state"));
      } catch { /* Browser preview keeps the fallback clock. */ }
    })();
    return () => { cancelled = true; unlisten?.(); };
  }, []);
  // Local interpolation from the absolute deadline, so the clock keeps
  // moving even when the main window is minimized and its pushes throttle.
  useEffect(() => {
    if (!snapshot.running) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [snapshot.running]);
  const state = deriveMiniTimerState(snapshot, nowMs);
  const isFlowtime = state.mode === "flowtime";
  const pct = isFlowtime ? (state.elapsed % 3600) / 3600 * 100
    : state.target > 0 ? Math.min(100, state.elapsed / state.target * 100) : 0;
  const label = state.running ? "IN THE ZONE" : state.complete ? "COMPLETE" : state.elapsed > 0 ? "PAUSED" : "READY";
  const modeLabel = isFlowtime ? "FLOWTIME" : state.mode === "deep" ? "DEEP WORK"
    : state.mode === "short" ? "SHORT BREAK" : state.mode === "long" ? "LONG BREAK" : "FOCUS";
  return <div className="mini-window mini-window-timer" onPointerDown={startWindowDrag}>
    <button type="button" className="mini-widget-close" aria-label="Close mini timer" onClick={() => void closeMini("mini-timer")}><X size={13}/></button>
    <div className="timer-stage mini-timer-stage">
      <div className="timer-aura"/><div className="timer-halo halo-one"/>
      <svg className="timer-svg" viewBox="0 0 300 300">
        <circle cx="150" cy="150" r="132" className="timer-track"/>
        <circle cx="150" cy="150" r="132" className="timer-progress" style={{ strokeDasharray: 829, strokeDashoffset: 829 * (1 - pct / 100) }}/>
      </svg>
      <div className="timer-center mini-timer-center">
        <span className="timer-state">{label}</span>
        <strong>{formatClock(state.remaining)}</strong>
        <span>{modeLabel}</span>
      </div>
    </div>
  </div>;
}

export function MiniTranslatorWindow() {
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    // Race-safe sync: subscribe to targeted ai-session-changed events
    // BEFORE the initial read, and let the version tracker drop any
    // snapshot that is older than one already applied. A key saved,
    // changed, or cleared in the main window's Settings therefore
    // reaches this already-open window immediately, and a slow initial
    // read can never overwrite a newer event. Empty key = cleared.
    const tracker = createAiSessionTracker();
    const apply = (payload: unknown) => {
      const session = normalizeAiSession(payload);
      if (session && tracker.accept(session.version)) setSessionAI(session.key, session.model);
    };
    void (async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        const un = await listen("ai-session-changed", event => apply(event.payload));
        if (cancelled) { un(); return; }
        unlisten = un;
        const { invoke } = await import("@tauri-apps/api/core");
        apply(await invoke("get_ai_session"));
      } catch { /* Hint in the translator explains where to add the key. */ }
    })();
    return () => { cancelled = true; unlisten?.(); };
  }, []);
  return <div className="mini-window mini-window-translator">
    <div className="mini-widget-head" onPointerDown={startWindowDrag}>
      <GripHorizontal size={15}/><strong>Translator</strong><span>Drag to move</span>
      <button type="button" aria-label="Close mini translator" onClick={() => void closeMini("mini-translator")}><X size={15}/></button>
    </div>
    <FocusTranslator compact/>
  </div>;
}
