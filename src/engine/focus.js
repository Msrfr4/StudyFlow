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
