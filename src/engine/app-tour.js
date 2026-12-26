// Pure helpers for the Android first-run app tour.
//
// The app has no existing Android/platform detection: mobile layout is a
// CSS breakpoint (<=720px in styles/mobile.css) and the mini-widget code
// just tries the native window and falls back. So Android detection lives
// here, in one place, and is deliberately narrow: only a user agent or
// platform string that actually says "Android" counts. Desktop Windows /
// macOS / Linux, iOS, and plain mobile-width browser windows never
// auto-show the tour; the component itself can still be opened manually
// anywhere (e.g. a "Replay tour" button in Settings).
//
// Storage is injected ({ getItem, setItem, removeItem }, i.e.
// localStorage) so this stays testable under `node --test`. When no
// storage is passed, globalThis.localStorage is used if it exists.

/** localStorage key recording that the first-run tour has been seen. */
export const TOUR_STORAGE_KEY = "studyflow-app-tour-seen-v2";

/** Value written by markTourSeen. Any other non-empty value except
 *  "0"/"false" also counts as seen, so future writers stay compatible. */
export const TOUR_SEEN_VALUE = "1";

/** Step ids in display order; AppTour renders exactly these steps. */
export const TOUR_STEP_IDS = [
  "welcome",
  "focus-room",
  "planner-tasks",
  "ai",
  "statistics",
  "ambience",
  "mini-widgets",
  "done",
];

/** Minimum horizontal travel (px) for a touch swipe to change step. */
export const TOUR_SWIPE_THRESHOLD_PX = 48;

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // Access itself can throw in some webviews.
  }
}

function isStorageLike(value) {
  return Boolean(value) && typeof value === "object" && typeof value.getItem === "function";
}

/**
 * True only for Android: an Android user agent (the Tauri Android
 * WebView UA contains "Android"), a platform string of "Android"
 * (navigator.platform / navigator.userAgentData.platform), or an
 * object carrying any of those fields.
 *
 * Accepts: undefined (reads global navigator), a user-agent string,
 * a platform string, or { userAgent, platform, userAgentData } where
 * userAgentData is { platform } or a platform string.
 */
export function isAndroidLike(input) {
  let candidates = [];
  if (input === undefined) {
    const nav = globalThis.navigator;
    if (!nav) return false;
    candidates = [nav.userAgent, nav.platform, nav.userAgentData?.platform];
  } else if (typeof input === "string") {
    candidates = [input];
  } else if (input && typeof input === "object") {
    const data = input.userAgentData;
    candidates = [
      input.userAgent,
      input.platform,
      typeof data === "string" ? data : data?.platform,
    ];
  }
  return candidates.some(
    (value) => typeof value === "string" && /\bandroid\b/i.test(value),
  );
}

/**
 * Phone fallback: some Android WebViews report a reduced/desktop UA
 * with no "Android" token (Mohamed's device never auto-showed the
 * tour). A coarse pointer + narrow viewport is a phone in practice;
 * desktop windows report a fine pointer. Accepts injected
 * { coarsePointer, viewportWidth, maxTouchPoints } for tests, or
 * reads matchMedia/innerWidth/navigator in the browser.
 */
export function isPhoneLike(input) {
  let coarse, width, touch;
  if (input && typeof input === "object" && ("coarsePointer" in input || "viewportWidth" in input || "maxTouchPoints" in input)) {
    coarse = input.coarsePointer; width = input.viewportWidth; touch = input.maxTouchPoints;
  } else if (input === undefined || (input && typeof input === "object")) {
    try { coarse = globalThis.matchMedia?.("(pointer: coarse)")?.matches; } catch { coarse = undefined; }
    width = globalThis.innerWidth;
    touch = globalThis.navigator?.maxTouchPoints;
  } else return false;
  const narrow = typeof width === "number" && width > 0 && width <= 720;
  return Boolean(narrow && (coarse === true || (typeof touch === "number" && touch > 0 && coarse !== false)));
}

/** True when storage already records the tour as seen. Unreadable or
 *  missing storage counts as seen here (fail closed: never nag on
 *  every launch when "seen" cannot be persisted). */
export function hasSeenTour(storage) {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!isStorageLike(store)) return true;
  try {
    const raw = store.getItem(TOUR_STORAGE_KEY);
    if (typeof raw !== "string") return false;
    const value = raw.trim().toLowerCase();
    return value !== "" && value !== "0" && value !== "false";
  } catch {
    return true;
  }
}

/**
 * Whether the tour should auto-show on this launch: Android only, and
 * only until it has been seen (finished or skipped).
 *
 * Primary form: shouldShowTour(storage, platformInput) where
 * platformInput is anything isAndroidLike accepts. Both arguments are
 * optional (localStorage + navigator). A single non-storage argument
 * is treated as the platform input with default storage, and an
 * options object { storage, userAgent, platform, userAgentData } is
 * also accepted.
 */
export function shouldShowTour(storage, platformInput) {
  let store = storage;
  let platform = platformInput;
  if (
    storage &&
    typeof storage === "object" &&
    !isStorageLike(storage) &&
    ("storage" in storage || "userAgent" in storage || "platform" in storage || "userAgentData" in storage || "coarsePointer" in storage || "viewportWidth" in storage || "maxTouchPoints" in storage)
  ) {
    platform = storage;
    store = storage.storage;
  } else if (storage !== undefined && storage !== null && !isStorageLike(storage)) {
    platform = storage;
    store = undefined;
  }
  if (!isAndroidLike(platform) && !isPhoneLike(platform)) return false;
  return !hasSeenTour(store);
}

/** Record the tour as seen. Returns true when the write succeeded. */
export function markTourSeen(storage) {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store || typeof store.setItem !== "function") return false;
  try {
    store.setItem(TOUR_STORAGE_KEY, TOUR_SEEN_VALUE);
    return true;
  } catch {
    return false;
  }
}

/** Forget the seen flag (e.g. before a manual replay). Returns success. */
export function resetTourSeen(storage) {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store || typeof store.removeItem !== "function") return false;
  try {
    store.removeItem(TOUR_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Clamp a step index into [0, TOUR_STEP_IDS.length - 1]. */
export function clampTourStep(index) {
  const value = Number.isFinite(index) ? Math.trunc(index) : 0;
  return Math.min(Math.max(0, value), TOUR_STEP_IDS.length - 1);
}

/**
 * Resolve a touch swipe to a step delta: +1 for swipe-left (next),
 * -1 for swipe-right (back), 0 when the gesture is too short or
 * mostly vertical (a scroll, not a swipe). deltaX/deltaY are
 * end-minus-start in px.
 */
export function resolveTourSwipe(deltaX, deltaY, thresholdPx = TOUR_SWIPE_THRESHOLD_PX) {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return 0;
  if (Math.abs(deltaX) < thresholdPx) return 0;
  if (Math.abs(deltaY) > Math.abs(deltaX)) return 0;
  return deltaX < 0 ? 1 : -1;
}
