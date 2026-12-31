import test from "node:test";
import assert from "node:assert/strict";
import { clampWidgetPos, toggleMiniWidgets, parseWidgetPos, deriveMiniTimerState, miniTimerToggleAction } from "../src/engine/mini-widgets.js";

test("clamp keeps widget inside viewport", () => {
  assert.deepEqual(clampWidgetPos(-50, -50, 180, 180, 390, 844), { x: 8, y: 8 });
  assert.deepEqual(clampWidgetPos(9999, 9999, 180, 180, 390, 844), { x: 202, y: 656 });
  assert.deepEqual(clampWidgetPos(100, 200, 320, 300, 1280, 800), { x: 100, y: 200 });
});

test("mini button opens closed widgets, closes both when both open", () => {
  assert.deepEqual(toggleMiniWidgets(false, false), { timerOpen: true, translatorOpen: true });
  assert.deepEqual(toggleMiniWidgets(true, false), { timerOpen: true, translatorOpen: true });
  assert.deepEqual(toggleMiniWidgets(false, true), { timerOpen: true, translatorOpen: true });
  assert.deepEqual(toggleMiniWidgets(true, true), { timerOpen: false, translatorOpen: false });
});

test("parseWidgetPos falls back on bad data", () => {
  assert.deepEqual(parseWidgetPos('{"x":40,"y":60}', { x: 16, y: 16 }), { x: 40, y: 60 });
  assert.deepEqual(parseWidgetPos("nope", { x: 16, y: 16 }), { x: 16, y: 16 });
  assert.deepEqual(parseWidgetPos(null, { x: 16, y: 220 }), { x: 16, y: 220 });
});

test("parseWidgetPos upper-clamps a position saved on a larger screen", () => {
  const viewport = { width: 390, height: 844, widgetWidth: 190, widgetHeight: 190 };
  assert.deepEqual(parseWidgetPos('{"x":4000,"y":3000}', { x: 16, y: 16 }, viewport), { x: 192, y: 646 });
  assert.deepEqual(parseWidgetPos('{"x":40,"y":60}', { x: 16, y: 16 }, viewport), { x: 40, y: 60 });
  // Without a viewport the saved position is kept (lower clamp only).
  assert.deepEqual(parseWidgetPos('{"x":4000,"y":3000}', { x: 16, y: 16 }), { x: 4000, y: 3000 });
});

test("deriveMiniTimerState interpolates countdown from the deadline", () => {
  const state = { remaining: 600, elapsed: 900, target: 1500, mode: "pomodoro", running: true, complete: false, endsAt: 1_600_000, sentAt: 1_000_000, version: 5 };
  const later = deriveMiniTimerState(state, 1_300_000);
  assert.equal(later.remaining, 300);
  assert.equal(later.elapsed, 1200);
  assert.equal(later.complete, false);
  const done = deriveMiniTimerState(state, 1_700_000);
  assert.equal(done.remaining, 0);
  assert.equal(done.elapsed, 1500);
  assert.equal(done.complete, true);
});

test("deriveMiniTimerState interpolates flowtime and leaves paused state alone", () => {
  const flow = { remaining: 120, elapsed: 120, target: 0, mode: "flowtime", running: true, complete: false, endsAt: null, sentAt: 1_000_000, version: 5 };
  assert.equal(deriveMiniTimerState(flow, 1_065_000).elapsed, 185);
  const paused = { ...flow, running: false };
  assert.equal(deriveMiniTimerState(paused, 9_999_999).elapsed, 120);
});

import { clampMiniSize, parseMiniSize, resizeMiniSize, MINI_SIZE_PRESETS } from "../src/engine/mini-widgets.js";

test("mini size clamps to bounds and timer stays square", () => {
  assert.deepEqual(clampMiniSize("timer", 50, 900), { width: 420, height: 420 });
  assert.deepEqual(clampMiniSize("timer", 100, 100), { width: 140, height: 140 });
  assert.deepEqual(clampMiniSize("translator", 100, 9999), { width: 260, height: 720 });
  assert.deepEqual(clampMiniSize("translator", 400, 500), { width: 400, height: 500 });
});

test("parseMiniSize falls back to defaults and clamps saved values", () => {
  assert.deepEqual(parseMiniSize(null, "timer"), { width: 204, height: 204 });
  assert.deepEqual(parseMiniSize("nope", "translator"), { width: 330, height: 320 });
  assert.deepEqual(parseMiniSize('{"width":300,"height":300}', "timer"), { width: 300, height: 300 });
  assert.deepEqual(parseMiniSize('{"width":9999,"height":10}', "translator"), { width: 640, height: 240 });
});

test("corner drag resizes, timer follows dominant axis", () => {
  assert.deepEqual(resizeMiniSize("translator", { width: 330, height: 320 }, 70, -20), { width: 400, height: 300 });
  assert.deepEqual(resizeMiniSize("timer", { width: 204, height: 204 }, 96, 10), { width: 300, height: 300 });
  assert.deepEqual(resizeMiniSize("timer", { width: 204, height: 204 }, -500, -500), { width: 140, height: 140 });
  for (const kind of ["timer", "translator"]) {
    for (const preset of MINI_SIZE_PRESETS[kind]) {
      assert.deepEqual(clampMiniSize(kind, preset.width, preset.height), { width: preset.width, height: preset.height });
    }
  }
});

test("mini timer pause/play button action by state", () => {
  assert.equal(miniTimerToggleAction({ running: true, elapsed: 60, complete: false }), "pause");
  assert.equal(miniTimerToggleAction({ running: false, elapsed: 60, complete: false }), "resume");
  assert.equal(miniTimerToggleAction({ running: false, elapsed: 0, complete: false }), "start");
  // A completed session is never restarted from the mini pop-up.
  assert.equal(miniTimerToggleAction({ running: false, elapsed: 1500, complete: true }), "none");
  assert.equal(miniTimerToggleAction(null), "none");
  assert.equal(miniTimerToggleAction(undefined), "none");
});
