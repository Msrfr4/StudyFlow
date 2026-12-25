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
