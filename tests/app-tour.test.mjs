import test from "node:test";
import assert from "node:assert/strict";
import {
  TOUR_STORAGE_KEY,
  TOUR_SEEN_VALUE,
  TOUR_STEP_IDS,
  TOUR_STEPS,
  computeSpotlightLayout,
  isAndroidLike,
  isPhoneLike,
  hasSeenTour,
  shouldShowTour,
  markTourSeen,
  resetTourSeen,
  clampTourStep,
} from "../src/engine/app-tour.js";

const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const TAURI_ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 13; SM-A245F Build/TP1A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0 Mobile Safari/537.36";
const WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const MAC_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const LINUX_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test("tour steps walk the real pages in order with spotlight targets", () => {
  assert.ok(TOUR_STEPS.length >= 10 && TOUR_STEPS.length <= 14);
  assert.deepEqual(
    TOUR_STEPS.map((step) => [step.id, step.page, step.target]),
    [
      ["home-up-next", "dashboard", "home-up-next"],
      ["focus-timer", "focus", "focus-timer"],
      ["focus-lengths", "focus", "focus-lengths"],
      ["focus-translator", "focus", "focus-translator"],
      ["focus-ambience", "focus", "focus-ambience"],
      ["translator", "translator", "translator-main"],
      ["planner-build", "planner", "planner-build"],
      ["tasks-add", "tasks", "tasks-add"],
      ["tasks-filter", "tasks", "tasks-filter"],
      ["statistics", "statistics", "statistics-overview"],
      ["more-settings", "statistics", "more-settings"],
      ["settings-replay", "settings", "settings-tour"],
    ],
  );
  assert.deepEqual(TOUR_STEP_IDS, TOUR_STEPS.map((step) => step.id));
  // Every step names a data-tour target; ids are unique.
  assert.equal(new Set(TOUR_STEP_IDS).size, TOUR_STEP_IDS.length);
  for (const step of TOUR_STEPS) assert.ok(step.target.length > 0, step.id);
  // Form-factor fallbacks exist where the primary element is
  // mobile-only or mode-dependent.
  const byId = Object.fromEntries(TOUR_STEPS.map((step) => [step.id, step]));
  assert.equal(byId["home-up-next"].fallbackTarget, "home-start");
  assert.equal(byId["tasks-filter"].fallbackTarget, "tasks-search");
  assert.equal(byId["focus-lengths"].fallbackTarget, "focus-modes");
});

test("isAndroidLike accepts Android user agents and platform strings", () => {
  assert.equal(isAndroidLike(ANDROID_UA), true);
  assert.equal(isAndroidLike(TAURI_ANDROID_UA), true);
  assert.equal(isAndroidLike("Android"), true);
  assert.equal(isAndroidLike("android"), true);
  assert.equal(isAndroidLike({ userAgent: ANDROID_UA }), true);
  assert.equal(isAndroidLike({ platform: "Android" }), true);
  assert.equal(isAndroidLike({ userAgentData: { platform: "Android" } }), true);
  assert.equal(isAndroidLike({ userAgentData: "Android" }), true);
  // A desktop UA with an Android client-hint platform still counts.
  assert.equal(isAndroidLike({ userAgent: WINDOWS_UA, platform: "Android" }), true);
});

test("isAndroidLike rejects desktop, iOS, and empty input", () => {
  assert.equal(isAndroidLike(WINDOWS_UA), false);
  assert.equal(isAndroidLike(MAC_UA), false);
  assert.equal(isAndroidLike(LINUX_UA), false);
  assert.equal(isAndroidLike(IPHONE_UA), false);
  assert.equal(isAndroidLike("Win32"), false);
  assert.equal(isAndroidLike(""), false);
  assert.equal(isAndroidLike(null), false);
  assert.equal(isAndroidLike({}), false);
  assert.equal(isAndroidLike({ userAgent: null, platform: undefined }), false);
  // No navigator under node --test: never Android by default.
  assert.equal(isAndroidLike(), false);
});

test("shouldShowTour shows once on Android, never on desktop", () => {
  const fresh = fakeStorage();
  assert.equal(shouldShowTour(fresh, ANDROID_UA), true);
  assert.equal(shouldShowTour(fresh, { userAgent: TAURI_ANDROID_UA }), true);
  assert.equal(shouldShowTour(fresh, WINDOWS_UA), false);
  assert.equal(shouldShowTour(fresh, MAC_UA), false);
  assert.equal(shouldShowTour(fresh, LINUX_UA), false);
  assert.equal(shouldShowTour(fresh, IPHONE_UA), false);
  assert.equal(shouldShowTour(fresh), false); // no platform info under node
});

test("shouldShowTour stops after the tour is marked seen", () => {
  const storage = fakeStorage();
  assert.equal(shouldShowTour(storage, ANDROID_UA), true);
  assert.equal(markTourSeen(storage), true);
  assert.equal(storage.map.get(TOUR_STORAGE_KEY), TOUR_SEEN_VALUE);
  assert.equal(hasSeenTour(storage), true);
  assert.equal(shouldShowTour(storage, ANDROID_UA), false);
});

test("seen values: any non-empty value except 0/false counts", () => {
  for (const value of ["1", "true", "seen", "2026-12-26"]) {
    assert.equal(hasSeenTour(fakeStorage({ [TOUR_STORAGE_KEY]: value })), true, value);
  }
  for (const value of ["", "0", "false", "  "]) {
    assert.equal(hasSeenTour(fakeStorage({ [TOUR_STORAGE_KEY]: value })), false, JSON.stringify(value));
  }
  assert.equal(hasSeenTour(fakeStorage()), false);
});

test("shouldShowTour accepts options-object and platform-only forms", () => {
  const storage = fakeStorage();
  assert.equal(shouldShowTour({ storage, userAgent: ANDROID_UA }), true);
  assert.equal(shouldShowTour({ storage, platform: "Android" }), true);
  assert.equal(shouldShowTour({ storage, userAgent: WINDOWS_UA }), false);
  // Platform-only form falls back to default storage (absent under node,
  // which fails closed), so it must not throw and must not show.
  assert.equal(shouldShowTour(ANDROID_UA), false);
});

test("unavailable or throwing storage fails closed (no repeat nagging)", () => {
  assert.equal(hasSeenTour(null), true);
  assert.equal(shouldShowTour(null, ANDROID_UA), false);
  const throwing = {
    getItem() { throw new Error("denied"); },
    setItem() { throw new Error("denied"); },
    removeItem() { throw new Error("denied"); },
  };
  assert.equal(hasSeenTour(throwing), true);
  assert.equal(shouldShowTour(throwing, ANDROID_UA), false);
  assert.equal(markTourSeen(throwing), false);
  assert.equal(resetTourSeen(throwing), false);
  assert.equal(markTourSeen(null), false);
  assert.equal(resetTourSeen(null), false);
});

test("resetTourSeen makes the tour eligible again (manual replay)", () => {
  const storage = fakeStorage({ [TOUR_STORAGE_KEY]: TOUR_SEEN_VALUE });
  assert.equal(shouldShowTour(storage, ANDROID_UA), false);
  assert.equal(resetTourSeen(storage), true);
  assert.equal(storage.map.has(TOUR_STORAGE_KEY), false);
  assert.equal(shouldShowTour(storage, ANDROID_UA), true);
});

test("clampTourStep keeps indexes inside the step range", () => {
  assert.equal(clampTourStep(0), 0);
  assert.equal(clampTourStep(3), 3);
  assert.equal(clampTourStep(TOUR_STEP_IDS.length - 1), TOUR_STEP_IDS.length - 1);
  assert.equal(clampTourStep(-2), 0);
  assert.equal(clampTourStep(99), TOUR_STEP_IDS.length - 1);
  assert.equal(clampTourStep(2.9), 2);
  assert.equal(clampTourStep(Number.NaN), 0);
});



test("phone fallback: coarse pointer + narrow viewport shows tour without Android UA", () => {
  assert.equal(isPhoneLike({ coarsePointer: true, viewportWidth: 390 }), true);
  assert.equal(isPhoneLike({ coarsePointer: true, viewportWidth: 1280 }), false);
  assert.equal(isPhoneLike({ coarsePointer: false, viewportWidth: 390, maxTouchPoints: 0 }), false);
  assert.equal(shouldShowTour(fakeStorage(), { userAgent: LINUX_UA, coarsePointer: true, viewportWidth: 360 }), true);
  assert.equal(shouldShowTour(fakeStorage(), { userAgent: WINDOWS_UA, coarsePointer: false, viewportWidth: 390 }), false);
});

test("tour storage key is v3 so spotlight tour shows once to everyone", () => {
  assert.equal(TOUR_STORAGE_KEY, "studyflow-app-tour-seen-v3");
  // Seen flags from the old bottom-sheet tour do not suppress it.
  const legacy = fakeStorage({
    "studyflow-app-tour-seen-v1": "1",
    "studyflow-app-tour-seen-v2": "1",
  });
  assert.equal(shouldShowTour(legacy, ANDROID_UA), true);
  // But the new flag does, and desktop never auto-shows regardless.
  const seen = fakeStorage({ [TOUR_STORAGE_KEY]: "1" });
  assert.equal(shouldShowTour(seen, ANDROID_UA), false);
  assert.equal(shouldShowTour(fakeStorage(), WINDOWS_UA), false);
});

// --- Spotlight layout -------------------------------------------------------

const PHONE = { width: 390, height: 800 };
const BUBBLE = { width: 360, height: 300 };

test("layout: bubble below a top-of-page target, tail aimed at its center", () => {
  const layout = computeSpotlightLayout({
    targetRect: { left: 20, top: 90, width: 350, height: 150 },
    bubbleSize: BUBBLE,
    viewport: PHONE,
    reservedBottom: 86, // bottom nav
  });
  assert.equal(layout.placement, "below");
  assert.equal(layout.bubble.top, 90 + 150 + 18);
  assert.ok(layout.bubble.left >= 14);
  assert.ok(layout.bubble.left + layout.bubble.width <= PHONE.width - 14);
  // Tail points at target center (195), within the bubble.
  assert.equal(layout.bubble.left + layout.tailOffset, 195);
  // Ring pads the target by 8px.
  assert.deepEqual(layout.spotlight, { left: 12, top: 82, width: 366, height: 166 });
});

test("layout: bubble flips above a target near the bottom nav and clears it", () => {
  // Translator / More button territory: low target, nav reserved.
  const layout = computeSpotlightLayout({
    targetRect: { left: 300, top: 716, width: 64, height: 58 },
    bubbleSize: BUBBLE,
    viewport: PHONE,
    reservedBottom: 86,
  });
  assert.equal(layout.placement, "above");
  assert.ok(layout.bubble.top + BUBBLE.height <= PHONE.height - 86 - 14);
  assert.ok(layout.bubble.top >= 14);
  // Tail still aims at the More button center, clamped off corners.
  assert.ok(layout.tailOffset >= 30);
  assert.ok(layout.tailOffset <= layout.bubble.width - 30);
  assert.equal(layout.bubble.left + layout.tailOffset, 332);
});

test("layout: bubble clamps horizontally for edge targets, tail follows", () => {
  const layout = computeSpotlightLayout({
    targetRect: { left: 4, top: 100, width: 60, height: 48 },
    bubbleSize: BUBBLE,
    viewport: PHONE,
  });
  assert.equal(layout.bubble.left, 14);
  assert.equal(layout.tailOffset, 30); // clamped: target center is at 34
  const right = computeSpotlightLayout({
    targetRect: { left: 330, top: 100, width: 56, height: 48 },
    bubbleSize: BUBBLE,
    viewport: PHONE,
  });
  assert.equal(right.bubble.left + right.bubble.width, PHONE.width - 14);
  assert.equal(right.tailOffset, right.bubble.width - 30); // clamped off the corner
});

test("layout: safe-area insets shrink the bubble area", () => {
  const layout = computeSpotlightLayout({
    targetRect: { left: 20, top: 60, width: 200, height: 60 },
    bubbleSize: BUBBLE,
    viewport: PHONE,
    safeInsets: { top: 47, bottom: 34, left: 0, right: 0 },
    reservedBottom: 86,
  });
  assert.ok(layout.bubble.top >= 47 + 14);
  assert.ok(layout.maxBubbleHeight <= PHONE.height - 86 - 14 - (47 + 14));
});

test("layout: missing target centers the bubble with no ring or tail side", () => {
  const layout = computeSpotlightLayout({
    targetRect: null,
    bubbleSize: BUBBLE,
    viewport: PHONE,
    reservedBottom: 86,
  });
  assert.equal(layout.placement, "center");
  assert.equal(layout.spotlight, null);
  assert.ok(layout.bubble.top >= 14);
  assert.ok(layout.bubble.top + BUBBLE.height <= PHONE.height - 86);
});

test("layout: huge target clamps bubble into the nav-free area", () => {
  // Taller-than-screen panel: neither side fits, bubble must still
  // stay clear of the nav and cap its height for internal scroll.
  const layout = computeSpotlightLayout({
    targetRect: { left: 14, top: -200, width: 362, height: 1100 },
    bubbleSize: BUBBLE,
    viewport: PHONE,
    reservedBottom: 86,
  });
  assert.ok(layout.bubble.top >= 14);
  assert.ok(layout.bubble.top + Math.min(BUBBLE.height, layout.maxBubbleHeight) <= PHONE.height - 86 - 14 + 1);
  // Ring clamps to the visible viewport.
  assert.ok(layout.spotlight.top >= 2);
  assert.ok(layout.spotlight.top + layout.spotlight.height <= PHONE.height - 2);
});

test("layout: wide desktop can place the bubble beside the target", () => {
  const layout = computeSpotlightLayout({
    targetRect: { left: 280, top: 300, width: 220, height: 420 },
    bubbleSize: { width: 340, height: 320 },
    viewport: { width: 1440, height: 900 },
  });
  // Below/above do not fit a 320px bubble around a 420px target in
  // 900px height with margins... below space: 886-720-18=148; above:
  // 300-18-14=268. Both < 320, so it goes beside.
  assert.equal(layout.placement, "right");
  assert.equal(layout.bubble.left, 280 + 220 + 18);
  assert.ok(layout.tailOffset >= 30);
});

test("layout: narrow viewport shrinks bubble width to fit margins", () => {
  const layout = computeSpotlightLayout({
    targetRect: { left: 12, top: 80, width: 296, height: 120 },
    bubbleSize: BUBBLE,
    viewport: { width: 320, height: 640 },
    reservedBottom: 80,
  });
  assert.equal(layout.bubble.width, 320 - 28);
  assert.equal(layout.bubble.left, 14);
});
