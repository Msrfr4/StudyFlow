import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildFocusNotificationPayload,
  decideFocusNotificationAction,
  formatNotificationClock,
} from "../src/engine/focus-notification.js";
import { patchAndroidNotificationIcons } from "../scripts/patch-android-notification.mjs";

const NOW = 1_800_000_000_000;
const running = {
  taskId: "task-1", mode: "pomodoro", targetSeconds: 1500,
  elapsedSeconds: 120, running: true, startedAt: NOW - 60_000,
  firstStartedAt: NOW - 180_000, sessionId: "session-1",
};

test("idle focus room posts no notification", () => {
  assert.equal(buildFocusNotificationPayload(
    { ...running, running: false, elapsedSeconds: 0, startedAt: null },
    { now: NOW },
  ), null);
  assert.equal(buildFocusNotificationPayload(null, { now: NOW }), null);
});

test("running countdown uses a count-down chronometer ending at the target", () => {
  const payload = buildFocusNotificationPayload(running, { taskTitle: "Physics", now: NOW });
  assert.equal(payload.state, "running");
  assert.equal(payload.title, "Physics");
  assert.match(payload.body, /Pomodoro/);
  assert.equal(payload.countDown, true);
  // startedAt + (target - recorded elapsed): stable across UI ticks.
  assert.equal(payload.chronometerWhenMs, NOW - 60_000 + (1500 - 120) * 1000);
  assert.equal(payload.remainingSeconds, 1500 - 180);
  assert.deepEqual(payload.actions, ["pause", "finish", "cancel"]);
});

test("running payload is identical on later ticks (no shade re-posts)", () => {
  const first = buildFocusNotificationPayload(running, { taskTitle: "Physics", now: NOW });
  const later = buildFocusNotificationPayload(running, { taskTitle: "Physics", now: NOW + 30_000 });
  assert.equal(later.chronometerWhenMs, first.chronometerWhenMs);
  assert.equal(later.title, first.title);
  assert.equal(later.body, first.body);
});

test("paused session freezes remaining time in the body, offers Resume", () => {
  const payload = buildFocusNotificationPayload(
    { ...running, running: false, startedAt: null, elapsedSeconds: 600 },
    { taskTitle: "Physics", now: NOW },
  );
  assert.equal(payload.state, "paused");
  assert.equal(payload.chronometerWhenMs, null);
  assert.match(payload.body, /paused · 15:00 remaining/);
  assert.deepEqual(payload.actions, ["resume", "finish", "cancel"]);
});

test("complete session offers Finish/Cancel only", () => {
  const payload = buildFocusNotificationPayload(
    { ...running, running: false, startedAt: null, elapsedSeconds: 1500 },
    { now: NOW },
  );
  assert.equal(payload.state, "complete");
  assert.match(payload.body, /complete/);
  assert.deepEqual(payload.actions, ["finish", "cancel"]);
  // No task selected: mode + branding title.
  assert.equal(payload.title, "Pomodoro · StudyFlow");
});

test("flowtime counts up from the virtual start instant", () => {
  const payload = buildFocusNotificationPayload(
    { ...running, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 600 },
    { now: NOW },
  );
  assert.equal(payload.state, "running");
  assert.equal(payload.countDown, false);
  assert.equal(payload.chronometerWhenMs, NOW - 60_000 - 600_000);
});

test("long task titles are collapsed and capped for the shade", () => {
  const payload = buildFocusNotificationPayload(running, {
    taskTitle: `  ${"word ".repeat(40)}`,
    now: NOW,
  });
  assert.ok(payload.title.length <= 80);
  assert.ok(!payload.title.includes("  "));
});

test("shade actions only apply to snapshots they still fit", () => {
  const paused = { ...running, running: false, startedAt: null };
  const complete = { ...paused, elapsedSeconds: 1500 };
  const idle = { ...paused, elapsedSeconds: 0 };
  assert.equal(decideFocusNotificationAction("pause", running, NOW), "pause");
  assert.equal(decideFocusNotificationAction("pause", paused, NOW), null);
  assert.equal(decideFocusNotificationAction("resume", paused, NOW), "resume");
  assert.equal(decideFocusNotificationAction("resume", running, NOW), null);
  assert.equal(decideFocusNotificationAction("resume", complete, NOW), null);
  assert.equal(decideFocusNotificationAction("finish", running, NOW), "finish");
  assert.equal(decideFocusNotificationAction("cancel", paused, NOW), "cancel");
  assert.equal(decideFocusNotificationAction("cancel", idle, NOW), null);
  assert.equal(decideFocusNotificationAction("finish", idle, NOW), null);
  assert.equal(decideFocusNotificationAction("tap", idle, NOW), "open");
  assert.equal(decideFocusNotificationAction("explode", running, NOW), null);
});

test("notification clock formats minutes and hours", () => {
  assert.equal(formatNotificationClock(0), "0:00");
  assert.equal(formatNotificationClock(65), "1:05");
  assert.equal(formatNotificationClock(3661), "1:01:01");
});

test("icon patch copies branded drawables into the generated tree, idempotently", () => {
  const root = mkdtempSync(join(tmpdir(), "studyflow-notif-"));
  mkdirSync(join(root, "android-res", "drawable"), { recursive: true });
  mkdirSync(join(root, "src-tauri", "icons"), { recursive: true });
  mkdirSync(join(root, "src-tauri", "gen", "android"), { recursive: true });
  writeFileSync(join(root, "android-res", "drawable", "ic_stat_studyflow.xml"), "<vector/>");
  writeFileSync(join(root, "src-tauri", "icons", "128x128.png"), "png");
  const copied = patchAndroidNotificationIcons(root);
  assert.equal(copied.length, 2);
  for (const file of copied) assert.ok(existsSync(file), file);
  // Second run (CI re-init / local re-run) must not fail.
  assert.equal(patchAndroidNotificationIcons(root).length, 2);
});

test("icon patch fails loudly before android init", () => {
  const root = mkdtempSync(join(tmpdir(), "studyflow-notif-"));
  assert.throws(() => patchAndroidNotificationIcons(root), /tauri android init/);
});
