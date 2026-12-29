/**
 * Timestamp-based focus timing helpers.
 * Checkpoints keep the recoverable duration current without counting long gaps
 * that may have been caused by Windows sleep or the application being closed.
 */
// Persisted focus state comes from localStorage, so every numeric field
// is treated as untrusted: a corrupt value must degrade to 0 / a sane
// target, never propagate NaN into the timer display or a saved session.
function safeSeconds(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0;
}
function safeTargetSeconds(state) {
  const number = Number(state?.targetSeconds);
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 25 * 60;
}

export function elapsedFocusSeconds(state, now = Date.now()) {
  if (!state || typeof state !== "object") return 0;
  const base = safeSeconds(state.elapsedSeconds);
  const live = state.running && Number.isFinite(state.startedAt) && Number.isFinite(now)
    ? Math.max(0, Math.floor((now - state.startedAt) / 1000))
    : 0;
  const elapsed = base + live;
  if (state.mode === "flowtime") return elapsed;
  return Math.min(safeTargetSeconds(state), elapsed);
}

/**
 * Give a recovered/legacy focus state a stable session id.
 * A state that already carries an id keeps it (pause/resume, checkpoint and
 * recovery all spread the state, so the id survives them). A legacy state
 * without one gets an id only when a logical session has actually begun
 * (elapsed time recorded or a first start timestamp); an idle, never-started
 * state is normalised to sessionId: null so the id is minted when the
 * session really begins and is never reused after a finish/discard reset.
 */
export function ensureFocusSessionId(state, generate) {
  if (!state || typeof state !== "object") return state;
  if (typeof state.sessionId === "string" && state.sessionId) return state;
  const begun = safeSeconds(state.elapsedSeconds) > 0
    || (Number.isFinite(state.firstStartedAt) && state.firstStartedAt > 0);
  return { ...state, sessionId: begun ? generate() : null };
}

export function checkpointFocusState(state, now = Date.now()) {
  if (!state.running || !Number.isFinite(state.startedAt)) return state;
  return {
    ...state,
    elapsedSeconds: elapsedFocusSeconds(state, now),
    startedAt: now,
  };
}

const FOCUS_MODES = ["pomodoro", "deep", "flowtime", "short", "long"];

/**
 * Normalise a persisted focus state to a shape the timer can always
 * render and finish: known mode, finite non-negative elapsed, a usable
 * target (0 only for Flowtime), string task/session ids, and timestamps
 * that are either finite or null. Valid states pass through with their
 * values unchanged (a paused elapsed beyond a shortened target is real
 * recorded time and is preserved); only corrupt fields are repaired.
 * Returns null for anything that is not a plain state object.
 */
export function normalizeFocusState(state) {
  if (!state || typeof state !== "object" || Array.isArray(state)) return null;
  const mode = FOCUS_MODES.includes(state.mode) ? state.mode : "pomodoro";
  const timestamp = value => (Number.isFinite(value) && value > 0 ? value : null);
  return {
    ...state,
    taskId: typeof state.taskId === "string" ? state.taskId : "",
    mode,
    targetSeconds: mode === "flowtime" ? safeSeconds(state.targetSeconds) : safeTargetSeconds(state),
    elapsedSeconds: safeSeconds(state.elapsedSeconds),
    running: state.running === true && timestamp(state.startedAt) !== null,
    startedAt: timestamp(state.startedAt),
    firstStartedAt: timestamp(state.firstStartedAt),
    sessionId: typeof state.sessionId === "string" && state.sessionId ? state.sessionId : null,
  };
}

export function recoverFocusState(state, now = Date.now(), maxTrustedGapSeconds = 120) {
  const normalized = normalizeFocusState(state);
  if (!normalized) return null;
  if (!normalized.running) {
    // A state that claimed to be running but had no usable start
    // timestamp is an interrupted session, not a clean pause.
    if (state.running === true) {
      return { ...normalized, needsRecovery: true, recoveryGapSeconds: 0 };
    }
    return normalized;
  }

  const gapSeconds = Math.max(0, Math.floor((now - normalized.startedAt) / 1000));
  const trustedGap = Number.isFinite(maxTrustedGapSeconds) ? Math.max(0, maxTrustedGapSeconds) : 120;
  const canTrustGap = gapSeconds <= trustedGap;
  const recoveredBase = normalized.elapsedSeconds + (canTrustGap ? gapSeconds : 0);
  const recoveredElapsed = normalized.mode === "flowtime"
    ? recoveredBase
    : Math.min(normalized.targetSeconds, recoveredBase);

  return {
    ...normalized,
    elapsedSeconds: recoveredElapsed,
    running: false,
    startedAt: null,
    needsRecovery: true,
    recoveryGapSeconds: canTrustGap ? 0 : gapSeconds,
  };
}

/**
 * A paused session is one that has begun (recorded elapsed time) but is not
 * currently running — including a recovered/interrupted session and one that
 * auto-paused at its target. Replacing or discarding it loses that recorded
 * time, so those paths must ask first (Mohamed's decision, PR #20 follow-up).
 * A running session is not "paused": Rescue/Discard are only reachable for it
 * through the same handlers, and the confirmation message covers it too via
 * the elapsed check in pausedFocusReplacementConfirmation.
 */
export function hasPausedFocusSession(state) {
  if (!state || typeof state !== "object") return false;
  return !state.running && safeSeconds(state.elapsedSeconds) > 0;
}

/**
 * Returns the confirmation message to show before `action` (e.g. "Rescue
 * Mode" / "Discard") overwrites the current focus session, or null when
 * there is nothing to lose and the action may proceed without asking.
 * Any begun session with recorded time counts — paused, recovered, or
 * still running — because overwriting it discards that time either way.
 */
export function pausedFocusReplacementConfirmation(state, action) {
  if (!state || typeof state !== "object") return null;
  const elapsed = safeSeconds(state.elapsedSeconds);
  if (elapsed <= 0) return null;
  const minutes = Math.floor(elapsed / 60);
  const seconds = elapsed % 60;
  const recorded = minutes > 0
    ? `${minutes} min${seconds ? ` ${seconds} sec` : ""}`
    : `${seconds} sec`;
  const status = state.running ? "running" : "paused";
  return `You have a ${status} focus session with ${recorded} recorded. ${action} will replace it and that time will be lost. Continue?`;
}

/**
 * Identity check for the confirm-then-replace race: the session the user
 * confirmed replacing must still be the current one when the dialog
 * resolves. A running session's elapsed grows while the dialog is open,
 * so elapsed is only compared for paused sessions; identity is the
 * session id (falling back to firstStartedAt for legacy state). Any
 * change — finished, discarded, restarted, or a different session —
 * aborts the replace instead of discarding a session the user never
 * agreed to lose.
 */
export function focusSessionUnchanged(before, after) {
  if (!before || !after) return false;
  const beforeId = before.sessionId || before.firstStartedAt || null;
  const afterId = after.sessionId || after.firstStartedAt || null;
  if (!beforeId || beforeId !== afterId) return false;
  if (before.mode !== after.mode) return false;
  if (!before.running && !after.running) {
    return safeSeconds(before.elapsedSeconds) === safeSeconds(after.elapsedSeconds);
  }
  return true;
}

/**
 * A timed session is complete once its recorded elapsed time reaches the
 * target. Flowtime has no target, so it is never "complete" — it only ends
 * when the user finishes it. In the complete state Finish is the primary
 * action; Resume would be a dead button because no time remains.
 */
export function isFocusSessionComplete(state) {
  if (!state || typeof state !== "object" || state.mode === "flowtime") return false;
  const target = Number(state.targetSeconds);
  return Number.isFinite(target) && target > 0 && safeSeconds(state.elapsedSeconds) >= target;
}

/** Which button the Focus Room should present as the primary action. */
export function focusPrimaryAction(state) {
  if (isFocusSessionComplete(state)) return "finish";
  if (state && state.running) return "pause";
  if (state && safeSeconds(state.elapsedSeconds) > 0) return "resume";
  return "start";
}

/**
 * Auto-restart applies only to timed study modes (Pomodoro / Deep work)
 * whose target was reached. Breaks end normally so the user returns to
 * studying deliberately, and Flowtime never auto-restarts because it has
 * no completion point.
 */
export function shouldAutoRestartFocus(state, enabled) {
  return Boolean(enabled)
    && (state?.mode === "pomodoro" || state?.mode === "deep")
    && isFocusSessionComplete(state);
}

/**
 * The fresh session that replaces a completed one when auto-restart is on:
 * same task, mode and duration, zero elapsed, running from `now` — and a NEW
 * session id, so the completed session (saved under its own stable id) can
 * never be double-counted or credited twice.
 */
/** Brief grace period before an auto-restart actually starts. */
export const AUTO_RESTART_COUNTDOWN_SECONDS = 5;

/**
 * Decide what a session ending means for auto-restart. Only a natural
 * completion (timer reached its target, in-app or reported by the
 * background notification service) may auto-restart, and then only
 * after the countdown so the user can cancel. A manual Finish or a
 * Discard is the user ending the session deliberately: it never
 * auto-restarts, even if the target had been reached and the toggle
 * is on. Returns { action: "countdown", seconds } or { action: "none" }.
 */
export function planAutoRestart(state, { enabled, source } = {}) {
  if (source !== "natural-complete" && source !== "notification-complete") {
    return { action: "none" };
  }
  if (!shouldAutoRestartFocus(state, enabled)) return { action: "none" };
  return { action: "countdown", seconds: AUTO_RESTART_COUNTDOWN_SECONDS };
}

/** Whole seconds left until `deadlineMs`, clamped at 0 (ceil so the
 * banner shows the full countdown first and reaches 0 only at expiry). */
export function autoRestartCountdownRemaining(deadlineMs, nowMs = Date.now()) {
  const deadline = Number(deadlineMs);
  const now = Number(nowMs);
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function buildAutoRestartedFocusState(state, { now = Date.now(), sessionId } = {}) {
  return {
    taskId: state?.taskId || "",
    mode: state?.mode || "pomodoro",
    targetSeconds: safeTargetSeconds(state),
    elapsedSeconds: 0,
    running: true,
    startedAt: now,
    firstStartedAt: now,
    sessionId,
    needsRecovery: false,
    recoveryGapSeconds: 0,
  };
}

/**
 * Single source of truth for the preferred focus-session length:
 * Settings ("Preferred focus session") and the Focus Room length picker
 * write the same value. Applying it to an idle Pomodoro/Deep-work timer
 * retargets it immediately; a running or paused-with-time session keeps
 * its target (the new length applies to the next session). Breaks and
 * Flowtime are untouched.
 */
export function applyPreferredSessionMinutes(state, minutes) {
  if (!state || typeof state !== "object") return state;
  const value = Math.floor(Number(minutes));
  if (!Number.isFinite(value) || value <= 0) return state;
  if (state.mode !== "pomodoro" && state.mode !== "deep") return state;
  if (state.running || safeSeconds(state.elapsedSeconds) > 0) return state;
  if (state.targetSeconds === value * 60) return state;
  return { ...state, targetSeconds: value * 60 };
}

/** Focus Room session-length presets; anything else is a custom length. */
export const FOCUS_DURATION_PRESETS = [25, 60];
export const CUSTOM_DURATION_MIN_MINUTES = 1;
export const CUSTOM_DURATION_MAX_MINUTES = 480;

/**
 * Validate a user-entered custom session length in minutes.
 * Returns { ok: true, minutes } or { ok: false, error }.
 */
export function validateCustomDurationMinutes(input) {
  const text = String(input ?? "").trim();
  if (!text) return { ok: false, error: "Enter a length in minutes." };
  const minutes = Number(text);
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes)) {
    return { ok: false, error: "Use a whole number of minutes." };
  }
  if (minutes < CUSTOM_DURATION_MIN_MINUTES || minutes > CUSTOM_DURATION_MAX_MINUTES) {
    return { ok: false, error: `Choose between ${CUSTOM_DURATION_MIN_MINUTES} and ${CUSTOM_DURATION_MAX_MINUTES} minutes.` };
  }
  return { ok: true, minutes };
}

export function isPresetDurationMinutes(minutes) {
  return FOCUS_DURATION_PRESETS.includes(minutes);
}
