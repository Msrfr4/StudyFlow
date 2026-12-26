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
