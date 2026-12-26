import test from "node:test";
import assert from "node:assert/strict";
import { clampWidgetPos, toggleMiniWidgets, parseWidgetPos } from "../src/engine/mini-widgets.js";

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
