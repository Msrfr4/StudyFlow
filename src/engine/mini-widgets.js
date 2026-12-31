// Pure helpers for the two separate floating mini widgets (timer + translator).
export function clampWidgetPos(x, y, width, height, viewportWidth, viewportHeight) {
  const maxX = Math.max(8, viewportWidth - width - 8);
  const maxY = Math.max(8, viewportHeight - height - 8);
  return {
    x: Math.min(Math.max(8, x), maxX),
    y: Math.min(Math.max(8, y), maxY),
  };
}

// Mini timer button behavior: opens whichever widgets are closed;
// if both are already open, closes both.
export function toggleMiniWidgets(timerOpen, translatorOpen) {
  if (timerOpen && translatorOpen) return { timerOpen: false, translatorOpen: false };
  return { timerOpen: true, translatorOpen: true };
}

// viewport: optional { width, height, widgetWidth, widgetHeight }. When
// given, a position saved on a larger screen is upper-clamped so the
// widget cannot load off-screen (unreachable) on a smaller one.
export function parseWidgetPos(raw, fallback, viewport) {
  let pos = fallback;
  try {
    const saved = JSON.parse(raw || "null");
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      pos = { x: Math.max(8, saved.x), y: Math.max(8, saved.y) };
    }
  } catch {}
  if (viewport && Number.isFinite(viewport.width) && Number.isFinite(viewport.height)) {
    return clampWidgetPos(pos.x, pos.y, viewport.widgetWidth || 180, viewport.widgetHeight || 180, viewport.width, viewport.height);
  }
  return pos;
}

// Mini-timer interpolation: the main window sends a snapshot with an
// absolute deadline (endsAt, epoch ms) for countdown modes and a sentAt
// stamp for flowtime, so the mini window can tick locally between pushes
// instead of freezing whenever the main window is minimized/throttled.
// version is monotonic; callers drop snapshots older than the last applied.
export function deriveMiniTimerState(state, nowMs) {
  if (!state || typeof state !== "object") return state;
  if (!state.running) return { ...state, complete: state.complete === true };
  if (state.mode === "flowtime") {
    const sentAt = Number(state.sentAt) || nowMs;
    const elapsed = Math.max(0, Math.floor((Number(state.elapsed) || 0) + Math.max(0, nowMs - sentAt) / 1000));
    return { ...state, elapsed, remaining: elapsed, complete: false };
  }
  const endsAt = Number(state.endsAt);
  if (!Number.isFinite(endsAt) || endsAt <= 0) return { ...state };
  const remaining = Math.max(0, Math.ceil((endsAt - nowMs) / 1000));
  const target = Number(state.target) || 0;
  const elapsed = target > 0 ? Math.min(target, Math.max(0, target - remaining)) : Math.max(0, Number(state.elapsed) || 0);
  return { ...state, remaining, elapsed, complete: remaining <= 0 && target > 0 };
}

// What the circular mini timer's pause/play button should do for a given
// snapshot: pause a running session, resume a paused one, start a fresh
// one from READY, and nothing once complete (Finish lives in the main
// window, so a completed session can never be silently restarted here).
export function miniTimerToggleAction(state) {
  if (!state || typeof state !== "object") return "none";
  if (state.running) return "pause";
  if (state.complete) return "none";
  return (Number(state.elapsed) || 0) > 0 ? "resume" : "start";
}

// --- Mini size (resize) -------------------------------------------------
// Timer stays square (circular face); translator resizes freely.
// Sizes are logical px, shared by native windows and in-app floaters via
// the same localStorage keys (Tauri windows share one origin).
export const MINI_SIZE_LIMITS = {
  timer: { minWidth: 140, maxWidth: 420, minHeight: 140, maxHeight: 420, defaultWidth: 204, defaultHeight: 204 },
  translator: { minWidth: 260, maxWidth: 640, minHeight: 240, maxHeight: 720, defaultWidth: 330, defaultHeight: 320 },
};
export const MINI_SIZE_PRESETS = {
  timer: [
    { id: "S", width: 160, height: 160 },
    { id: "M", width: 204, height: 204 },
    { id: "L", width: 280, height: 280 },
    { id: "XL", width: 360, height: 360 },
  ],
  translator: [
    { id: "S", width: 300, height: 280 },
    { id: "M", width: 330, height: 320 },
    { id: "L", width: 440, height: 440 },
    { id: "XL", width: 560, height: 560 },
  ],
};
export function miniSizeStorageKey(kind) { return `studyflow-mini-${kind}-size`; }
export function miniPosStorageKey(kind) { return `studyflow-mini-${kind}-pos`; }

export function clampMiniSize(kind, width, height) {
  const limits = MINI_SIZE_LIMITS[kind] || MINI_SIZE_LIMITS.translator;
  let w = Number.isFinite(width) ? width : limits.defaultWidth;
  let h = Number.isFinite(height) ? height : limits.defaultHeight;
  if (kind === "timer") { const side = Math.max(w, h); w = side; h = side; }
  w = Math.round(Math.min(limits.maxWidth, Math.max(limits.minWidth, w)));
  h = Math.round(Math.min(limits.maxHeight, Math.max(limits.minHeight, h)));
  if (kind === "timer") h = w;
  return { width: w, height: h };
}

export function parseMiniSize(raw, kind) {
  const limits = MINI_SIZE_LIMITS[kind] || MINI_SIZE_LIMITS.translator;
  try {
    const saved = JSON.parse(raw || "null");
    if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
      return clampMiniSize(kind, saved.width, saved.height);
    }
  } catch {}
  return { width: limits.defaultWidth, height: limits.defaultHeight };
}

// Corner-drag resize: start size + pointer delta, clamped. Timer follows
// the larger axis so diagonal drags feel natural and the face stays round.
export function resizeMiniSize(kind, start, dx, dy) {
  if (kind === "timer") {
    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    return clampMiniSize(kind, start.width + delta, start.height + delta);
  }
  return clampMiniSize(kind, start.width + dx, start.height + dy);
}
