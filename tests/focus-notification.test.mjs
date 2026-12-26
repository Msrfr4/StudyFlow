import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildFocusNotificationPayload,
  decideFocusNotificationAction,
  formatNotificationClock,
  normalizeNotificationAction,
} from "../src/engine/focus-notification.js";
import {
  patchAndroidNotificationIcons,
  verifyStudyFlowServicePlugin,
} from "../scripts/patch-android-notification.mjs";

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

test("payload carries target/auto-restart/session for the native service", () => {
  const payload = buildFocusNotificationPayload(running, { now: NOW, autoRestart: true });
  assert.equal(payload.targetSeconds, 1500);
  assert.equal(payload.autoRestart, true);
  assert.equal(payload.sessionId, "session-1");
  const plain = buildFocusNotificationPayload(running, { now: NOW });
  assert.equal(plain.autoRestart, false);
});

test("background actions are judged at tap time and reject other sessions", () => {
  // Pause tapped 10s before the target, delivered long after it: the
  // snapshot is judged as of the tap, so the pause still counts.
  const nearEnd = { ...running, elapsedSeconds: 1400, startedAt: NOW };
  assert.equal(
    decideFocusNotificationAction("pause", nearEnd, NOW + 3_600_000, {
      timestampMs: NOW + 90_000, sessionId: "session-1",
    }),
    "pause",
  );
  // Same tap without a timestamp looks complete by delivery time.
  assert.equal(decideFocusNotificationAction("pause", nearEnd, NOW + 3_600_000), null);
  // A tap from a previous (already auto-restarted) session is stale.
  assert.equal(
    decideFocusNotificationAction("cancel", running, NOW, { sessionId: "old-session" }),
    null,
  );
  assert.equal(
    decideFocusNotificationAction("complete", running, NOW, { sessionId: "old-session" }),
    null,
  );
});

test("service completion applies to a running timed session only", () => {
  assert.equal(
    decideFocusNotificationAction("complete", running, NOW, { sessionId: "session-1" }),
    "complete",
  );
  const flowtime = { ...running, mode: "flowtime", targetSeconds: 0 };
  assert.equal(decideFocusNotificationAction("complete", flowtime, NOW), null);
  const paused = { ...running, running: false, startedAt: null };
  assert.equal(decideFocusNotificationAction("complete", paused, NOW), null);
});

test("normalizeNotificationAction accepts objects and legacy strings", () => {
  assert.deepEqual(normalizeNotificationAction("pause"), { action: "pause" });
  assert.deepEqual(
    normalizeNotificationAction({
      id: "1-2", action: "finish", source: "notification",
      timestampMs: NOW, sessionId: "session-1",
    }),
    {
      id: "1-2", action: "finish", source: "notification",
      timestampMs: NOW, sessionId: "session-1",
    },
  );
  assert.equal(normalizeNotificationAction(null), null);
  assert.equal(normalizeNotificationAction({ nope: true }), null);
  assert.equal(normalizeNotificationAction(42), null);
});

function fakePluginRoot() {
  const root = mkdtempSync(join(tmpdir(), "studyflow-service-"));
  const plugin = join(root, "crates", "tauri-plugin-studyflow-service");
  mkdirSync(join(plugin, "android", "src", "main", "res", "drawable"), { recursive: true });
  mkdirSync(join(plugin, "src"), { recursive: true });
  writeFileSync(
    join(plugin, "android", "src", "main", "res", "drawable", "ic_stat_studyflow.xml"),
    "<vector/>",
  );
  writeFileSync(join(plugin, "android", "build.gradle.kts"), "// gradle");
  writeFileSync(join(plugin, "src", "lib.rs"), "// lib");
  writeFileSync(join(plugin, "src", "mobile.rs"), "// mobile");
  writeFileSync(
    join(plugin, "android", "src", "main", "AndroidManifest.xml"),
    [
      "com.studyflow.service.StudyFlowForegroundService",
      "com.studyflow.service.NotificationActionReceiver",
      'android:foregroundServiceType="mediaPlayback|specialUse"',
      "android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE",
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
      "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
      'android:exported="false"',
    ].join("\n"),
  );
  return root;
}

test("service plugin verification passes on complete assets, idempotently", () => {
  const root = fakePluginRoot();
  const verified = verifyStudyFlowServicePlugin(root);
  assert.equal(verified.length, 5);
  for (const file of verified) assert.ok(existsSync(file), file);
  // The legacy workflow/generate-icons entry point verifies, not copies.
  assert.equal(patchAndroidNotificationIcons(root).length, 5);
  assert.ok(!existsSync(join(root, "src-tauri", "gen")));
});

test("service plugin verification fails loudly on missing assets", () => {
  const root = mkdtempSync(join(tmpdir(), "studyflow-service-"));
  assert.throws(() => verifyStudyFlowServicePlugin(root), /asset is missing/);
  const broken = fakePluginRoot();
  writeFileSync(
    join(broken, "crates", "tauri-plugin-studyflow-service", "android", "src", "main", "AndroidManifest.xml"),
    "<manifest/>",
  );
  assert.throws(() => verifyStudyFlowServicePlugin(broken), /lost a required declaration/);
});
