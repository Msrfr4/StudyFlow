import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { GripHorizontal, Pause, Play, X } from "lucide-react";
import { FocusTranslator } from "./Translator";
import { deriveMiniTimerState, miniTimerToggleAction, parseMiniSize, resizeMiniSize, clampMiniSize, miniSizeStorageKey, miniPosStorageKey, MINI_SIZE_PRESETS } from "../engine/mini-widgets.js";
import type { MiniKind, MiniSize } from "../engine/mini-widgets.js";

// Native always-on-top mini windows (desktop). Each is its own Tauri window
// loading index.html?mini=timer|translator, so minimizing the main window
// leaves them floating above other apps. Timer state is pushed by the main
// window through Rust (event + stored snapshot). The translator needs no
// shared state: it uses the same hybrid engine as the Translator page.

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


// Restore persisted size/position, persist native move/resize, and expose
// corner-drag + preset resizing. localStorage is shared across Tauri
// windows (same origin), so in-app floaters and native minis agree.
function useMiniWindowSize(kind: MiniKind) {
  const [size, setSize] = useState<MiniSize>(() => parseMiniSize(localStorage.getItem(miniSizeStorageKey(kind)), kind));
  const sizeRef = useRef(size); sizeRef.current = size;
  const applySize = async (next: MiniSize, persist = true) => {
    const clamped = clampMiniSize(kind, next.width, next.height);
    setSize(clamped);
    if (persist) { try { localStorage.setItem(miniSizeStorageKey(kind), JSON.stringify(clamped)); } catch {} }
    try {
      const { getCurrentWindow, LogicalSize } = await import("@tauri-apps/api/window");
      await getCurrentWindow().setSize(new LogicalSize(clamped.width, clamped.height));
    } catch { /* Browser preview: CSS size only. */ }
  };
  useEffect(() => {
    let cancelled = false; const unlisteners: Array<() => void> = [];
    void (async () => {
      try {
        const { getCurrentWindow, LogicalSize, LogicalPosition } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        const saved = parseMiniSize(localStorage.getItem(miniSizeStorageKey(kind)), kind);
        await win.setSize(new LogicalSize(saved.width, saved.height));
        try {
          const pos = JSON.parse(localStorage.getItem(miniPosStorageKey(kind)) || "null");
          if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) await win.setPosition(new LogicalPosition(pos.x, pos.y));
        } catch {}
        if (cancelled) return;
        unlisteners.push(await win.onResized(async ({ payload }) => {
          const scale = await win.scaleFactor().catch(() => 1);
          const next = clampMiniSize(kind, payload.width / scale, payload.height / scale);
          setSize(next);
          try { localStorage.setItem(miniSizeStorageKey(kind), JSON.stringify(next)); } catch {}
        }));
        unlisteners.push(await win.onMoved(async ({ payload }) => {
          const scale = await win.scaleFactor().catch(() => 1);
          try { localStorage.setItem(miniPosStorageKey(kind), JSON.stringify({ x: Math.round(payload.x / scale), y: Math.round(payload.y / scale) })); } catch {}
        }));
      } catch { /* Browser preview. */ }
    })();
    return () => { cancelled = true; unlisteners.forEach(un => un()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  const startResize = (event: ReactPointerEvent) => {
    event.preventDefault(); event.stopPropagation();
    const startX = event.clientX, startY = event.clientY, start = sizeRef.current;
    const move = (e: PointerEvent) => { void applySize(resizeMiniSize(kind, start, e.clientX - startX, e.clientY - startY), false); };
    const up = (e: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      void applySize(resizeMiniSize(kind, start, e.clientX - startX, e.clientY - startY));
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  return { size, applySize, startResize };
}

function MiniResizeHandle({ onPointerDown, label }: { onPointerDown: (e: ReactPointerEvent) => void; label: string }) {
  return <button type="button" className="mini-resize-handle" aria-label={label} title="Drag to resize"
    onPointerDown={onPointerDown}><svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M11 1 1 11M11 6 6 11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none"/></svg></button>;
}

function MiniSizePresets({ kind, size, onPick }: { kind: MiniKind; size: MiniSize; onPick: (s: MiniSize) => void }) {
  return <span className="mini-size-presets" role="group" aria-label="Mini size">
    {MINI_SIZE_PRESETS[kind].map(preset => <button key={preset.id} type="button"
      className={size.width === preset.width && size.height === preset.height ? "selected" : ""}
      aria-label={`Size ${preset.id}`} aria-pressed={size.width === preset.width && size.height === preset.height}
      onClick={() => onPick({ width: preset.width, height: preset.height })}
      onPointerDown={e => e.stopPropagation()}>{preset.id}</button>)}
  </span>;
}

export function MiniTimerWindow() {
  const { size, applySize, startResize } = useMiniWindowSize("timer");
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
  const toggleAction = miniTimerToggleAction(state);
  const toggleLabel = toggleAction === "pause" ? "Pause timer" : toggleAction === "resume" ? "Resume timer" : "Start timer";
  const [toggling, setToggling] = useState(false);
  async function togglePause() {
    if (toggleAction === "none" || toggling) return;
    setToggling(true);
    const before = snapshot;
    // Optimistic flip so the button answers instantly even while the
    // main window is minimized; its next snapshot push confirms it.
    const at = Date.now();
    const derived = deriveMiniTimerState(before, at);
    setSnapshot({ ...derived, running: toggleAction !== "pause",
      endsAt: toggleAction !== "pause" && derived.mode !== "flowtime" ? at + derived.remaining * 1000 : null,
      sentAt: at });
    setNowMs(at);
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("toggle_mini_timer_pause");
    } catch { setSnapshot(before); }
    finally { setToggling(false); }
  }
  return <div className="mini-window mini-window-timer" onPointerDown={startWindowDrag}>
    <button type="button" className="mini-widget-close" aria-label="Close mini timer" onClick={() => void closeMini("mini-timer")}><X size={13}/></button>
    <MiniSizePresets kind="timer" size={size} onPick={next => void applySize(next)}/>
    <MiniResizeHandle label="Resize mini timer" onPointerDown={startResize}/>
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
    <button type="button" className="mini-timer-toggle" aria-label={toggleLabel} title={toggleLabel}
      aria-pressed={state.running} disabled={toggleAction === "none" || toggling}
      onClick={() => void togglePause()} onPointerDown={e => e.stopPropagation()}>
      {state.running ? <Pause size={16}/> : <Play size={16}/>}
    </button>
  </div>;
}

export function MiniTranslatorWindow() {
  const { size, applySize, startResize } = useMiniWindowSize("translator");
  return <div className="mini-window mini-window-translator">
    <div className="mini-widget-head" onPointerDown={startWindowDrag}>
      <GripHorizontal size={15}/><strong>Translator</strong><span>Drag to move</span>
      <MiniSizePresets kind="translator" size={size} onPick={next => void applySize(next)}/>
      <button type="button" aria-label="Close mini translator" onClick={() => void closeMini("mini-translator")}><X size={15}/></button>
    </div>
    <FocusTranslator compact/>
    <MiniResizeHandle label="Resize mini translator" onPointerDown={startResize}/>
  </div>;
}
