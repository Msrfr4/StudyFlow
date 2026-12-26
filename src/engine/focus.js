/**
 * Timestamp-based focus timing helpers.
 * Checkpoints keep the recoverable duration current without counting long gaps
 * that may have been caused by Windows sleep or the application being closed.
 */
export function elapsedFocusSeconds(state, now = Date.now()) {
  const base = Math.max(0, Number(state.elapsedSeconds || 0));
  const live = state.running && Number.isFinite(state.startedAt)
    ? Math.max(0, Math.floor((now - state.startedAt) / 1000))
    : 0;
  const elapsed = base + live;
  if (state.mode === "flowtime") return elapsed;
  const target = Math.max(1, Number(state.targetSeconds || 1));
  return Math.min(target, elapsed);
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
  const begun = Math.max(0, Number(state.elapsedSeconds || 0)) > 0
    || Number.isFinite(state.firstStartedAt);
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

export function recoverFocusState(state, now = Date.now(), maxTrustedGapSeconds = 120) {
  if (!state || typeof state !== "object") return null;
  if (!state.running) return state;

  const lastCheckpoint = Number.isFinite(state.startedAt) ? state.startedAt : now;
  const gapSeconds = Math.max(0, Math.floor((now - lastCheckpoint) / 1000));
  const canTrustGap = gapSeconds <= maxTrustedGapSeconds;
  const recoveredBase = Math.max(0, Number(state.elapsedSeconds || 0)) + (canTrustGap ? gapSeconds : 0);
  const recoveredElapsed = state.mode === "flowtime"
    ? recoveredBase
    : Math.min(Math.max(1, Number(state.targetSeconds || 1)), recoveredBase);

  return {
    ...state,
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
  return !state.running && Math.max(0, Number(state.elapsedSeconds || 0)) > 0;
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
  const elapsed = Math.max(0, Math.floor(Number(state.elapsedSeconds || 0)));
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
    return Math.floor(Number(before.elapsedSeconds || 0)) === Math.floor(Number(after.elapsedSeconds || 0));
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
  const target = Math.max(0, Number(state.targetSeconds || 0));
  return target > 0 && Math.max(0, Number(state.elapsedSeconds || 0)) >= target;
}

/** Which button the Focus Room should present as the primary action. */
export function focusPrimaryAction(state) {
  if (isFocusSessionComplete(state)) return "finish";
  if (state && state.running) return "pause";
  if (state && Math.max(0, Number(state.elapsedSeconds || 0)) > 0) return "resume";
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
 * same task, mode and duration, zero elapsed, already running — and a NEW
 * session id, so the completed session (saved under its own stable id) can
 * never be double-counted or credited twice.
 */
export function buildAutoRestartedFocusState(state, { now = Date.now(), sessionId } = {}) {
  return {
    taskId: state?.taskId || "",
    mode: state?.mode || "pomodoro",
    targetSeconds: Math.max(1, Number(state?.targetSeconds || 25 * 60)),
    elapsedSeconds: 0,
    running: true,
    startedAt: now,
    firstStartedAt: now,
    sessionId,
    needsRecovery: false,
    recoveryGapSeconds: 0,
  };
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
