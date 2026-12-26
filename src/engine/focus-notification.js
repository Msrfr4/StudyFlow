/**
 * Pure logic for the Android ongoing focus-timer notification.
 *
 * The React timer stays the single source of truth; this module only
 * translates a focus snapshot into the payload the Rust/Android side
 * renders (title/body/chronometer/action set), and decides what a
 * notification action (Pause/Resume/Finish/Cancel/tap) is allowed to do
 * to the current snapshot. Keeping both decisions pure makes the shade
 * behaviour testable without a device.
 */
import { elapsedFocusSeconds, isFocusSessionComplete } from "./focus.js";

export const FOCUS_NOTIFICATION_ACTIONS = ["pause", "resume", "finish", "cancel", "tap"];

const MODE_LABELS = {
  pomodoro: "Pomodoro",
  deep: "Deep work",
  flowtime: "Flowtime",
  short: "Short break",
  long: "Long break",
};

export function focusModeLabel(mode) {
  return MODE_LABELS[mode] || "Focus";
}

/** mm:ss, or h:mm:ss once an hour is involved (Flowtime / deep work). */
export function formatNotificationClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(rest).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function cleanTitle(value) {
  const title = typeof value === "string" ? value.trim() : "";
  // Notification titles are single-line; collapse whitespace and cap the
  // length so a very long task name cannot break the shade layout.
  const collapsed = title.replace(/\s+/g, " ");
  return collapsed.length > 80 ? `${collapsed.slice(0, 79)}…` : collapsed;
}

/**
 * Build the notification payload for a focus snapshot, or null when no
 * session has begun (idle Focus Room => no notification in the shade).
 *
 * Chronometer contract (Android setWhen + setUsesChronometer):
 * - running countdown: chronometerWhenMs is the wall-clock end instant
 *   and countDown is true, so the shade counts the remaining time down
 *   by itself with no per-second updates from the app.
 * - running Flowtime: chronometerWhenMs is the (virtual) start instant
 *   of the elapsed time and countDown is false, counting up.
 * - paused/complete: no chronometer; the frozen remaining/elapsed time
 *   is written into the body instead.
 * The instants are derived from startedAt + recorded elapsed, so they
 * are stable across UI ticks and only change on start/pause/resume.
 */
export function buildFocusNotificationPayload(focus, { taskTitle = "", now = Date.now() } = {}) {
  if (!focus || typeof focus !== "object") return null;
  const elapsed = elapsedFocusSeconds(focus, now);
  const begun = focus.running === true || elapsed > 0;
  if (!begun) return null;

  const mode = typeof focus.mode === "string" ? focus.mode : "pomodoro";
  const label = focusModeLabel(mode);
  const title = cleanTitle(taskTitle) || `${label} · StudyFlow`;
  const isFlowtime = mode === "flowtime";
  const target = Math.max(0, Math.floor(Number(focus.targetSeconds) || 0));
  const remaining = isFlowtime ? 0 : Math.max(0, target - elapsed);
  const complete = isFocusSessionComplete({ ...focus, elapsedSeconds: elapsed });
  const running = focus.running === true && !complete;
  const startedAt = Number.isFinite(focus.startedAt) ? focus.startedAt : now;
  const recorded = Math.max(0, Math.floor(Number(focus.elapsedSeconds) || 0));

  let state;
  let body;
  let chronometerWhenMs = null;
  let countDown = false;
  if (complete) {
    state = "complete";
    body = `${label} complete · ${formatNotificationClock(elapsed)} focused — Finish to save`;
  } else if (running) {
    state = "running";
    if (isFlowtime) {
      body = `${label} · focusing`;
      chronometerWhenMs = startedAt - recorded * 1000;
    } else {
      body = `${label} · focusing`;
      chronometerWhenMs = startedAt + Math.max(0, target - recorded) * 1000;
      countDown = true;
    }
  } else {
    state = "paused";
    body = isFlowtime
      ? `${label} paused · ${formatNotificationClock(elapsed)} focused`
      : `${label} paused · ${formatNotificationClock(remaining)} remaining`;
  }

  return {
    state,
    title,
    body,
    mode,
    elapsedSeconds: elapsed,
    remainingSeconds: remaining,
    chronometerWhenMs,
    countDown,
    // Shade buttons per state. Cancel is always present while a session
    // exists; it discards without saving (after the in-app confirmation
    // the existing discard flow already requires for recorded time).
    actions: state === "running"
      ? ["pause", "finish", "cancel"]
      : state === "paused"
        ? ["resume", "finish", "cancel"]
        : ["finish", "cancel"],
  };
}

/**
 * Decide what a notification action may do to the current snapshot.
 * Returns the handler name to run ("pause" | "resume" | "finish" |
 * "cancel" | "open") or null when the action no longer applies (stale
 * shade button after the session already changed in the app), so a late
 * tap can never pause/finish/discard the wrong session state.
 */
export function decideFocusNotificationAction(action, focus, now = Date.now()) {
  if (action === "tap") return "open";
  if (!FOCUS_NOTIFICATION_ACTIONS.includes(action)) return null;
  if (!focus || typeof focus !== "object") return null;
  const elapsed = elapsedFocusSeconds(focus, now);
  const begun = focus.running === true || elapsed > 0;
  if (!begun) return null;
  const complete = isFocusSessionComplete({ ...focus, elapsedSeconds: elapsed });
  switch (action) {
    case "pause":
      return focus.running === true && !complete ? "pause" : null;
    case "resume":
      return focus.running !== true && !complete ? "resume" : null;
    case "finish":
      return "finish";
    case "cancel":
      return "cancel";
    default:
      return null;
  }
}
