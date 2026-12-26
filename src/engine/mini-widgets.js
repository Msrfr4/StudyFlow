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

export function parseWidgetPos(raw, fallback) {
  try {
    const saved = JSON.parse(raw || "null");
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      return { x: Math.max(8, saved.x), y: Math.max(8, saved.y) };
    }
  } catch {}
  return fallback;
}
