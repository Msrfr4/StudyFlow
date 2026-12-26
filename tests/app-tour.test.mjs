import test from "node:test";
import assert from "node:assert/strict";
import {
  TOUR_STORAGE_KEY,
  TOUR_SEEN_VALUE,
  TOUR_STEP_IDS,
  TOUR_SWIPE_THRESHOLD_PX,
  isAndroidLike,
  isPhoneLike,
  hasSeenTour,
  shouldShowTour,
  markTourSeen,
  resetTourSeen,
  clampTourStep,
  resolveTourSwipe,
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

test("tour steps cover the required topics in order", () => {
  assert.deepEqual(TOUR_STEP_IDS, [
    "welcome",
    "focus-room",
    "planner-tasks",
    "ai",
    "statistics",
    "ambience",
    "mini-widgets",
    "done",
  ]);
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

test("resolveTourSwipe maps horizontal swipes to step deltas", () => {
  assert.equal(resolveTourSwipe(-80, 5), 1); // swipe left -> next
  assert.equal(resolveTourSwipe(80, -5), -1); // swipe right -> back
  assert.equal(resolveTourSwipe(-TOUR_SWIPE_THRESHOLD_PX, 0), 1);
  assert.equal(resolveTourSwipe(TOUR_SWIPE_THRESHOLD_PX, 0), -1);
});

test("resolveTourSwipe ignores short, vertical, and invalid gestures", () => {
  assert.equal(resolveTourSwipe(-20, 0), 0);
  assert.equal(resolveTourSwipe(0, 0), 0);
  assert.equal(resolveTourSwipe(-60, 90), 0); // mostly vertical: a scroll
  assert.equal(resolveTourSwipe(60, -90), 0);
  assert.equal(resolveTourSwipe(Number.NaN, 0), 0);
  assert.equal(resolveTourSwipe(-80, Number.NaN), 0);
  assert.equal(resolveTourSwipe(-30, 0, 24), 1); // custom threshold
});

test("phone fallback: coarse pointer + narrow viewport shows tour without Android UA", () => {
  assert.equal(isPhoneLike({ coarsePointer: true, viewportWidth: 390 }), true);
  assert.equal(isPhoneLike({ coarsePointer: true, viewportWidth: 1280 }), false);
  assert.equal(isPhoneLike({ coarsePointer: false, viewportWidth: 390, maxTouchPoints: 0 }), false);
  assert.equal(shouldShowTour(fakeStorage(), { userAgent: LINUX_UA, coarsePointer: true, viewportWidth: 360 }), true);
  assert.equal(shouldShowTour(fakeStorage(), { userAgent: WINDOWS_UA, coarsePointer: false, viewportWidth: 390 }), false);
});

test("tour storage key is v2 so users who never saw v1 get the tour", () => {
  assert.equal(TOUR_STORAGE_KEY, "studyflow-app-tour-seen-v2");
  const legacy = fakeStorage({ "studyflow-app-tour-seen-v1": "1" });
  assert.equal(shouldShowTour(legacy, ANDROID_UA), true);
});
