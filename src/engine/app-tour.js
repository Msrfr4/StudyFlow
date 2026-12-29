// Pure helpers for the spotlight guided tour (features/AppTour.tsx).
//
// The tour walks the real app page by page: every step names the page
// App.tsx must navigate to and the `data-tour` value of the real UI
// element to spotlight on that page. AppTour measures that element,
// dims everything else, and floats a thought-bubble explanation next
// to it. All geometry lives here (computeSpotlightLayout) so it is
// testable under `node --test` without a DOM.
//
// Auto-show rules: Android (or a phone-like WebView) only, once per
// tour version. Desktop never auto-shows; replaying manually from
// More -> App tour (or Settings -> App tour) works anywhere.
// Storage is injected ({ getItem, setItem, removeItem }, i.e.
// localStorage); without it, globalThis.localStorage is used.

/** localStorage key recording that this tour version has been seen.
 *  Bump the version whenever the tour changes enough that everyone
 *  should see it once more (v3 = spotlight per-page tour; v2 was the
 *  bottom-sheet slideshow). */
export const TOUR_STORAGE_KEY = "studyflow-app-tour-seen-v3";

/** Value written by markTourSeen. Any other non-empty value except
 *  "0"/"false" also counts as seen, so future writers stay compatible. */
export const TOUR_SEEN_VALUE = "1";

/**
 * Tour steps in display order. `page` is the App.tsx Page id the tour
 * navigates to before spotlighting; `target` is the `data-tour` value
 * of the element to highlight; `fallbackTarget` is used when the
 * primary element is not rendered/visible on this form factor (e.g.
 * the mobile-only Up Next card vs the desktop dashboard banner, the
 * mobile task-range chips vs the desktop search box, the bottom-nav
 * More button vs the desktop sidebar Settings item).
 */
export const TOUR_STEPS = [
  { id: "home-up-next", page: "dashboard", target: "home-up-next", fallbackTarget: "home-start" },
  { id: "focus-timer", page: "focus", target: "focus-timer" },
  { id: "focus-lengths", page: "focus", target: "focus-lengths", fallbackTarget: "focus-modes" },
  { id: "focus-translator", page: "focus", target: "focus-translator" },
  { id: "focus-ambience", page: "focus", target: "focus-ambience" },
  { id: "translator", page: "translator", target: "translator-main" },
  { id: "planner-build", page: "planner", target: "planner-build" },
  { id: "tasks-add", page: "tasks", target: "tasks-add" },
  { id: "tasks-filter", page: "tasks", target: "tasks-filter", fallbackTarget: "tasks-search" },
  { id: "statistics", page: "statistics", target: "statistics-overview" },
  // Stays on Statistics and spotlights the nav entry that leads to
  // the secondary pages (More on mobile, Settings in the sidebar).
  { id: "more-settings", page: "statistics", target: "more-settings" },
  { id: "settings-replay", page: "settings", target: "settings-tour" },
];

/** Step ids in display order; AppTour renders exactly these steps. */
export const TOUR_STEP_IDS = TOUR_STEPS.map((step) => step.id);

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
 * Whether the tour should auto-show on this launch: Android/phone
 * only, and only until this tour version has been seen (finished or
 * skipped). Desktop never auto-shows.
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

// ---------------------------------------------------------------------------
// Spotlight geometry
// ---------------------------------------------------------------------------

const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

function finite(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Lay out the spotlight ring and thought bubble for one step.
 *
 * Input:
 *   targetRect   { left, top, width, height } of the highlighted
 *                element in viewport coordinates, or null when the
 *                element could not be found (bubble centers, no ring).
 *   bubbleSize   { width, height } measured bubble size. Width is
 *                re-clamped to the viewport; height is the natural
 *                content height (the bubble scrolls internally when
 *                maxBubbleHeight is smaller).
 *   viewport     { width, height }.
 *   safeInsets   { top, right, bottom, left } device safe areas.
 *   reservedBottom  px at the viewport bottom the bubble must not
 *                cover (mobile bottom navigation + gap). The ring may
 *                still highlight an element inside it (the More
 *                button lives there); only the bubble avoids it.
 *   margin       minimum gap between bubble and viewport edges.
 *   gap          gap between target and bubble (room for the tail).
 *   spotlightPad padding added around the target for the ring.
 *
 * Output:
 *   placement    "below" | "above" | "right" | "left" | "center"
 *                (where the bubble sits relative to the target; the
 *                tail points back the opposite way).
 *   spotlight    padded, viewport-clamped ring rect, or null.
 *   bubble       { left, top, width } to position the bubble.
 *   tailOffset   px from the bubble's left edge (below/above) or top
 *                edge (left/right) to the tail center, aimed at the
 *                target center and kept off the rounded corners.
 *   maxBubbleHeight  tallest the bubble may grow inside the safe,
 *                nav-free area.
 */
export function computeSpotlightLayout(input = {}) {
  const viewportWidth = Math.max(0, finite(input.viewport?.width, 0));
  const viewportHeight = Math.max(0, finite(input.viewport?.height, 0));
  const safe = {
    top: Math.max(0, finite(input.safeInsets?.top, 0)),
    right: Math.max(0, finite(input.safeInsets?.right, 0)),
    bottom: Math.max(0, finite(input.safeInsets?.bottom, 0)),
    left: Math.max(0, finite(input.safeInsets?.left, 0)),
  };
  const margin = Math.max(0, finite(input.margin, 14));
  const gap = Math.max(0, finite(input.gap, 18));
  const pad = Math.max(0, finite(input.spotlightPad, 8));
  const reservedBottom = clamp(finite(input.reservedBottom, 0), 0, viewportHeight);

  // Area the bubble may occupy: inside safe areas, clear of the nav.
  const areaLeft = safe.left + margin;
  const areaRight = viewportWidth - safe.right - margin;
  const areaTop = safe.top + margin;
  const areaBottom = Math.min(
    viewportHeight - safe.bottom - margin,
    viewportHeight - reservedBottom - margin,
  );
  const areaWidth = Math.max(0, areaRight - areaLeft);
  const areaHeight = Math.max(0, areaBottom - areaTop);
  const maxBubbleHeight = Math.max(0, Math.floor(areaHeight));

  const bubbleWidth = Math.floor(clamp(finite(input.bubbleSize?.width, 340), 0, areaWidth || finite(input.bubbleSize?.width, 340)));
  const bubbleHeight = Math.max(0, finite(input.bubbleSize?.height, 260));
  const effectiveHeight = Math.min(bubbleHeight, areaHeight || bubbleHeight);

  const target = input.targetRect;
  const hasTarget =
    target &&
    Number.isFinite(target.left) && Number.isFinite(target.top) &&
    Number.isFinite(target.width) && Number.isFinite(target.height) &&
    target.width > 0 && target.height > 0;

  if (!hasTarget) {
    return {
      placement: "center",
      spotlight: null,
      bubble: {
        left: Math.round(areaLeft + Math.max(0, (areaWidth - bubbleWidth) / 2)),
        top: Math.round(areaTop + Math.max(0, (areaHeight - effectiveHeight) / 2)),
        width: bubbleWidth,
      },
      tailOffset: Math.round(bubbleWidth / 2),
      maxBubbleHeight,
    };
  }

  const tLeft = target.left;
  const tTop = target.top;
  const tRight = target.left + target.width;
  const tBottom = target.top + target.height;
  const tCenterX = target.left + target.width / 2;
  const tCenterY = target.top + target.height / 2;

  // Ring: padded around the target, clamped to the raw viewport so a
  // taller-than-screen panel still rings its visible portion.
  const spotLeft = clamp(tLeft - pad, 2, viewportWidth - 2);
  const spotTop = clamp(tTop - pad, 2, viewportHeight - 2);
  const spotRight = clamp(tRight + pad, spotLeft, viewportWidth - 2);
  const spotBottom = clamp(tBottom + pad, spotTop, viewportHeight - 2);
  const spotlight = {
    left: Math.round(spotLeft),
    top: Math.round(spotTop),
    width: Math.round(spotRight - spotLeft),
    height: Math.round(spotBottom - spotTop),
  };

  const spaceBelow = areaBottom - tBottom - gap;
  const spaceAbove = tTop - gap - areaTop;
  const spaceRight = areaRight - tRight - gap;
  const spaceLeft = tLeft - gap - areaLeft;

  let placement;
  if (spaceBelow >= effectiveHeight || spaceAbove >= effectiveHeight) {
    // Prefer below (reading order) unless only above fits, or below
    // is cramped while above is roomy.
    placement =
      spaceBelow >= effectiveHeight && (spaceAbove < effectiveHeight || spaceBelow >= spaceAbove * 0.6)
        ? "below"
        : "above";
  } else if (spaceRight >= bubbleWidth || spaceLeft >= bubbleWidth) {
    placement = spaceRight >= spaceLeft ? "right" : "left";
  } else {
    // Nothing fully fits (huge target / short landscape): take the
    // roomiest vertical side and clamp into the area; the bubble
    // scrolls internally instead of covering the nav or safe areas.
    placement = spaceBelow >= spaceAbove ? "below" : "above";
  }

  let left;
  let top;
  let tailOffset;
  if (placement === "below" || placement === "above") {
    left = clamp(tCenterX - bubbleWidth / 2, areaLeft, areaRight - bubbleWidth);
    top =
      placement === "below"
        ? clamp(tBottom + gap, areaTop, areaBottom - effectiveHeight)
        : clamp(tTop - gap - effectiveHeight, areaTop, areaBottom - effectiveHeight);
    tailOffset = clamp(tCenterX - left, 30, bubbleWidth - 30);
  } else {
    top = clamp(tCenterY - effectiveHeight / 2, areaTop, areaBottom - effectiveHeight);
    left =
      placement === "right"
        ? clamp(tRight + gap, areaLeft, areaRight - bubbleWidth)
        : clamp(tLeft - gap - bubbleWidth, areaLeft, areaRight - bubbleWidth);
    tailOffset = clamp(tCenterY - top, 30, effectiveHeight - 30);
  }

  return {
    placement,
    spotlight,
    bubble: { left: Math.round(left), top: Math.round(top), width: bubbleWidth },
    tailOffset: Math.round(tailOffset),
    maxBubbleHeight,
  };
}
