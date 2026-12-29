import test from "node:test";
import assert from "node:assert/strict";
import { applyPreferredSessionMinutes, buildAutoRestartedFocusState, checkpointFocusState, elapsedFocusSeconds, ensureFocusSessionId, focusPrimaryAction, hasPausedFocusSession, isFocusSessionComplete, pausedFocusReplacementConfirmation, focusSessionUnchanged, recoverFocusState, shouldAutoRestartFocus, planAutoRestart, autoRestartCountdownRemaining, AUTO_RESTART_COUNTDOWN_SECONDS } from "../src/engine/focus.js";

const base = { taskId: "task-1", mode: "pomodoro", targetSeconds: 1500, elapsedSeconds: 120, running: true, startedAt: 100_000, firstStartedAt: 90_000, sessionId: "session-1" };

test("elapsed focus time is calculated from timestamps, not UI tick counts", () => {
  assert.equal(elapsedFocusSeconds(base, 130_500), 150);
});

test("checkpoint preserves elapsed work and restarts the live interval", () => {
  const checkpoint = checkpointFocusState(base, 130_500);
  assert.equal(checkpoint.elapsedSeconds, 150);
  assert.equal(checkpoint.startedAt, 130_500);
  assert.equal(checkpoint.running, true);
});

test("short recovery gaps are included in the saved focus duration", () => {
  const recovered = recoverFocusState(base, 130_000);
  assert.equal(recovered.elapsedSeconds, 150);
  assert.equal(recovered.running, false);
  assert.equal(recovered.needsRecovery, true);
  assert.equal(recovered.recoveryGapSeconds, 0);
});

test("long recovery gaps are not counted as focused time", () => {
  const recovered = recoverFocusState(base, 700_000);
  assert.equal(recovered.elapsedSeconds, 120);
  assert.equal(recovered.running, false);
  assert.equal(recovered.recoveryGapSeconds, 600);
});

test("timer never exceeds the target duration", () => {
  assert.equal(elapsedFocusSeconds({ ...base, targetSeconds: 300, elapsedSeconds: 290, startedAt: 100_000 }, 120_000), 300);
});

test("Flowtime elapsed time is not capped by a countdown target", () => {
  const flow = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 290, startedAt: 100_000 };
  assert.equal(elapsedFocusSeconds(flow, 200_000), 390);
});

test("Flowtime checkpoints preserve elapsed time beyond the previous timer target", () => {
  const flow = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 290 };
  const checkpoint = checkpointFocusState(flow, 200_000);
  assert.equal(checkpoint.elapsedSeconds, 390);
  assert.equal(checkpoint.startedAt, 200_000);
});

test("Flowtime recovery does not clamp verified time to a countdown target", () => {
  const flow = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 290, startedAt: 100_000 };
  const recovered = recoverFocusState(flow, 130_000);
  assert.equal(recovered.elapsedSeconds, 320);
  assert.equal(recovered.running, false);
});

test("Flowtime recovery excludes an untrusted long app-closed gap", () => {
  const flow = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 290, startedAt: 100_000 };
  const recovered = recoverFocusState(flow, 700_000);
  assert.equal(recovered.elapsedSeconds, 290);
  assert.equal(recovered.running, false);
  assert.equal(recovered.recoveryGapSeconds, 600);
});

test("checkpoint preserves the session id", () => {
  assert.equal(checkpointFocusState(base, 130_500).sessionId, "session-1");
  // Not running: checkpoint returns the state untouched, id included.
  assert.equal(checkpointFocusState({ ...base, running: false, startedAt: null }, 130_500).sessionId, "session-1");
});

test("recovery preserves the session id across short and long gaps", () => {
  assert.equal(recoverFocusState(base, 130_000).sessionId, "session-1");
  assert.equal(recoverFocusState(base, 700_000).sessionId, "session-1");
  // Already paused/recovered state is returned as-is, id included.
  assert.equal(recoverFocusState({ ...base, running: false, startedAt: null }, 700_000).sessionId, "session-1");
});

test("legacy state without a session id gets one when the session had begun", () => {
  const { sessionId: _dropped, ...legacy } = base;
  let generated = 0;
  const generate = () => `generated-${++generated}`;
  // Elapsed time recorded (paused legacy session).
  assert.equal(ensureFocusSessionId({ ...legacy, running: false, startedAt: null }, generate).sessionId, "generated-1");
  // No elapsed yet, but a first start was recorded.
  assert.equal(ensureFocusSessionId({ ...legacy, elapsedSeconds: 0 }, generate).sessionId, "generated-2");
  // Recovered running legacy session: recovery first, then id assignment.
  const recovered = recoverFocusState(legacy, 130_000);
  assert.equal(ensureFocusSessionId(recovered, generate).sessionId, "generated-3");
});

test("legacy idle state without a session id stays null until it begins", () => {
  let generated = 0;
  const idle = { taskId: "", mode: "pomodoro", targetSeconds: 1500, elapsedSeconds: 0, running: false, startedAt: null, firstStartedAt: null };
  const ensured = ensureFocusSessionId(idle, () => `generated-${++generated}`);
  assert.equal(ensured.sessionId, null);
  assert.equal(generated, 0);
});

test("ensureFocusSessionId preserves an existing id without generating", () => {
  let generated = 0;
  const ensured = ensureFocusSessionId(base, () => `generated-${++generated}`);
  assert.equal(ensured.sessionId, "session-1");
  assert.equal(generated, 0);
});

test("pause/resume simulation preserves the session id", () => {
  // Mirrors App.tsx: pause and resume spread the current state.
  const paused = { ...base, elapsedSeconds: 150, running: false, startedAt: null };
  const resumed = { ...paused, running: true, startedAt: 200_000, sessionId: paused.sessionId || "must-not-be-used" };
  assert.equal(paused.sessionId, "session-1");
  assert.equal(resumed.sessionId, "session-1");
  assert.equal(ensureFocusSessionId(resumed, () => "must-not-be-used").sessionId, "session-1");
});

test("a new session after a finish/discard reset gets a fresh id", () => {
  let generated = 0;
  const generate = () => `generated-${++generated}`;
  // Finish/discard reset in App.tsx: sessionId back to null, nothing begun.
  const reset = { taskId: "", mode: "pomodoro", targetSeconds: 1500, elapsedSeconds: 0, running: false, startedAt: null, firstStartedAt: null, sessionId: null };
  assert.equal(ensureFocusSessionId(reset, generate).sessionId, null);
  // Once the next session begins (first start recorded), it mints a new id
  // that is never the finished session's id.
  const begun = { ...reset, running: true, startedAt: 300_000, firstStartedAt: 300_000, elapsedSeconds: 5 };
  const next = ensureFocusSessionId(begun, generate);
  assert.equal(next.sessionId, "generated-1");
  assert.notEqual(next.sessionId, base.sessionId);
});


// --- Confirmation before Rescue/Discard replace a paused session (PR #20) ---

test("paused session with recorded time requires confirmation naming the action and time", () => {
  const paused = { ...base, elapsedSeconds: 754, running: false, startedAt: null };
  assert.equal(hasPausedFocusSession(paused), true);
  const message = pausedFocusReplacementConfirmation(paused, "Rescue Mode");
  assert.match(message, /paused focus session/);
  assert.match(message, /12 min 34 sec/);
  assert.match(message, /Rescue Mode will replace it and that time will be lost/);
  assert.match(pausedFocusReplacementConfirmation(paused, "Discarding this session"), /Discarding this session will replace it/);
});

test("recovered/interrupted session counts as paused and requires confirmation", () => {
  const recovered = { ...recoverFocusState(base, 700_000) };
  assert.equal(recovered.running, false);
  assert.equal(hasPausedFocusSession(recovered), true);
  assert.notEqual(pausedFocusReplacementConfirmation(recovered, "Discarding this session"), null);
});

test("idle session with no recorded time proceeds without confirmation", () => {
  const idle = { taskId: "", mode: "pomodoro", targetSeconds: 1500, elapsedSeconds: 0, running: false, startedAt: null, firstStartedAt: null, sessionId: null };
  assert.equal(hasPausedFocusSession(idle), false);
  assert.equal(pausedFocusReplacementConfirmation(idle, "Rescue Mode"), null);
  assert.equal(pausedFocusReplacementConfirmation(null, "Rescue Mode"), null);
  assert.equal(pausedFocusReplacementConfirmation(undefined, "Discard"), null);
});

test("running session is not paused but overwriting it still asks first", () => {
  assert.equal(hasPausedFocusSession(base), false);
  assert.match(pausedFocusReplacementConfirmation(base, "Rescue Mode"), /running focus session with 2 min recorded/);
});

test("sub-minute paused session reports seconds", () => {
  const paused = { ...base, elapsedSeconds: 45, running: false, startedAt: null };
  assert.match(pausedFocusReplacementConfirmation(paused, "Discarding this session"), /45 sec recorded/);
});

// --- Session-complete primary action + auto-restart toggle ---

test("completed timed session makes Finish the primary action, never Resume", () => {
  const complete = { ...base, elapsedSeconds: 1500, running: false, startedAt: null };
  assert.equal(isFocusSessionComplete(complete), true);
  assert.equal(focusPrimaryAction(complete), "finish");
  assert.equal(focusPrimaryAction({ ...complete, mode: "deep", targetSeconds: 3000, elapsedSeconds: 3000 }), "finish");
  assert.equal(focusPrimaryAction({ ...complete, mode: "short", targetSeconds: 300, elapsedSeconds: 300 }), "finish");
});

test("primary action follows running/paused/idle states before completion", () => {
  assert.equal(focusPrimaryAction(base), "pause");
  assert.equal(focusPrimaryAction({ ...base, running: false, startedAt: null }), "resume");
  assert.equal(focusPrimaryAction({ ...base, elapsedSeconds: 0, running: false, startedAt: null }), "start");
  assert.equal(isFocusSessionComplete({ ...base, elapsedSeconds: 1499, running: false }), false);
});

test("flowtime is never complete and never auto-restarts", () => {
  const flow = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 7200, running: false, startedAt: null };
  assert.equal(isFocusSessionComplete(flow), false);
  assert.equal(focusPrimaryAction(flow), "resume");
  assert.equal(shouldAutoRestartFocus(flow, true), false);
});

test("auto-restart only when enabled, timed study mode, and target reached", () => {
  const complete = { ...base, elapsedSeconds: 1500, running: false, startedAt: null };
  assert.equal(shouldAutoRestartFocus(complete, true), true);
  assert.equal(shouldAutoRestartFocus({ ...complete, mode: "deep" }, true), true);
  assert.equal(shouldAutoRestartFocus(complete, false), false);
  assert.equal(shouldAutoRestartFocus({ ...complete, elapsedSeconds: 1499 }, true), false);
  assert.equal(shouldAutoRestartFocus({ ...complete, mode: "short", targetSeconds: 300, elapsedSeconds: 300 }, true), false);
  assert.equal(shouldAutoRestartFocus({ ...complete, mode: "long", targetSeconds: 900, elapsedSeconds: 900 }, true), false);
});

test("auto-restarted session keeps task/mode/duration, runs immediately, new id", () => {
  const complete = { ...base, elapsedSeconds: 1500, running: false, startedAt: null };
  const next = buildAutoRestartedFocusState(complete, { now: 2_000_000, sessionId: "session-2" });
  assert.equal(next.taskId, "task-1");
  assert.equal(next.mode, "pomodoro");
  assert.equal(next.targetSeconds, 1500);
  assert.equal(next.elapsedSeconds, 0);
  assert.equal(next.running, true);
  assert.equal(next.startedAt, 2_000_000);
  assert.equal(next.firstStartedAt, 2_000_000);
  assert.notEqual(next.sessionId, complete.sessionId);
  assert.equal(isFocusSessionComplete(next), false);
  assert.equal(focusPrimaryAction(next), "pause");
});

test("focusSessionUnchanged guards the confirm-then-replace race", () => {
  const paused = { sessionId: "s1", mode: "pomodoro", running: false, elapsedSeconds: 300, firstStartedAt: 1000 };
  assert.equal(focusSessionUnchanged(paused, { ...paused }), true);
  // Finished/discarded/restarted while the dialog was open: different id.
  assert.equal(focusSessionUnchanged(paused, { ...paused, sessionId: "s2" }), false);
  assert.equal(focusSessionUnchanged(paused, { ...paused, sessionId: null, firstStartedAt: null }), false);
  // Paused elapsed changed under the dialog.
  assert.equal(focusSessionUnchanged(paused, { ...paused, elapsedSeconds: 60 }), false);
  // Running elapsed naturally grows: same identity still counts unchanged.
  const running = { ...paused, running: true };
  assert.equal(focusSessionUnchanged(running, { ...running, elapsedSeconds: 999 }), true);
  assert.equal(focusSessionUnchanged(null, paused), false);
});

test("corrupt persisted focus state is repaired instead of propagating NaN", async () => {
  const { normalizeFocusState } = await import("../src/engine/focus.js");
  const repaired = recoverFocusState(
    { taskId: 42, mode: "bogus", targetSeconds: "x", elapsedSeconds: "abc", running: true, startedAt: null, firstStartedAt: "y", sessionId: 7 },
    100_000,
  );
  assert.equal(repaired.mode, "pomodoro");
  assert.equal(repaired.targetSeconds, 1500);
  assert.equal(repaired.elapsedSeconds, 0);
  assert.equal(repaired.running, false);
  assert.equal(repaired.needsRecovery, true);
  assert.equal(repaired.taskId, "");
  assert.equal(repaired.sessionId, null);
  assert.equal(normalizeFocusState([]), null);
  assert.equal(recoverFocusState("nope", 100_000), null);
  assert.equal(elapsedFocusSeconds({ mode: "pomodoro", targetSeconds: NaN, elapsedSeconds: "abc", running: false }, 100_000), 0);
  assert.equal(pausedFocusReplacementConfirmation({ mode: "pomodoro", elapsedSeconds: NaN, running: false }, "Discard"), null);
});

test("normalization preserves a valid paused session, including elapsed beyond a shortened target", () => {
  const paused = { taskId: "t", mode: "pomodoro", targetSeconds: 1500, elapsedSeconds: 2000, running: false, startedAt: null, firstStartedAt: 5000, sessionId: "s1" };
  const recovered = recoverFocusState(paused, 100_000);
  assert.equal(recovered.elapsedSeconds, 2000);
  assert.equal(recovered.sessionId, "s1");
  assert.equal(recovered.firstStartedAt, 5000);
});

test("preferred session minutes retarget an idle Focus Room timer immediately", () => {
  const idle = { ...base, elapsedSeconds: 0, running: false, startedAt: null, firstStartedAt: null, sessionId: null };
  assert.equal(applyPreferredSessionMinutes(idle, 45).targetSeconds, 45 * 60);
  assert.equal(applyPreferredSessionMinutes({ ...idle, mode: "deep" }, 90).targetSeconds, 90 * 60);
  // Same value: state returned unchanged (no re-render churn).
  assert.equal(applyPreferredSessionMinutes(idle, 25), idle);
});

test("preferred session minutes never retarget a running or paused session", () => {
  assert.equal(applyPreferredSessionMinutes(base, 45), base); // running
  const paused = { ...base, running: false, startedAt: null };
  assert.equal(applyPreferredSessionMinutes(paused, 45), paused); // elapsed > 0
  const flow = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 0, running: false, startedAt: null };
  assert.equal(applyPreferredSessionMinutes(flow, 45), flow);
  const brk = { ...base, mode: "short", elapsedSeconds: 0, running: false, startedAt: null };
  assert.equal(applyPreferredSessionMinutes(brk, 45), brk);
  const idle = { ...base, elapsedSeconds: 0, running: false, startedAt: null };
  assert.equal(applyPreferredSessionMinutes(idle, 0), idle);
  assert.equal(applyPreferredSessionMinutes(idle, "nope"), idle);
});

test("startup applies preferred minutes over a persisted idle 25-minute timer", () => {
  // Persisted idle state from an older build (25:00) + Settings preference 50:
  // refresh() runs applyPreferredSessionMinutes on load, so Focus Room opens at 50:00.
  const persistedIdle = { taskId: "", mode: "pomodoro", targetSeconds: 25 * 60, elapsedSeconds: 0, running: false, startedAt: null, firstStartedAt: null, sessionId: null };
  assert.equal(applyPreferredSessionMinutes(persistedIdle, 50).targetSeconds, 50 * 60);
});


// --- Auto-restart countdown / cancel -----------------------------------

test("natural completion with auto-restart on plans a cancellable countdown", () => {
  const complete = { ...base, elapsedSeconds: 1500, running: false, startedAt: null };
  assert.equal(AUTO_RESTART_COUNTDOWN_SECONDS, 5);
  assert.deepEqual(
    planAutoRestart(complete, { enabled: true, source: "natural-complete" }),
    { action: "countdown", seconds: 5 },
  );
  assert.deepEqual(
    planAutoRestart(complete, { enabled: true, source: "notification-complete" }),
    { action: "countdown", seconds: 5 },
  );
  assert.deepEqual(
    planAutoRestart({ ...complete, mode: "deep" }, { enabled: true, source: "natural-complete" }),
    { action: "countdown", seconds: 5 },
  );
});

test("manual finish and discard never auto-restart, even at the target", () => {
  const complete = { ...base, elapsedSeconds: 1500, running: false, startedAt: null };
  for (const source of ["manual-finish", "discard", undefined, "resume"]) {
    assert.deepEqual(planAutoRestart(complete, { enabled: true, source }), { action: "none" });
  }
});

test("countdown only when enabled, timed study mode, and target reached", () => {
  const complete = { ...base, elapsedSeconds: 1500, running: false, startedAt: null };
  assert.deepEqual(planAutoRestart(complete, { enabled: false, source: "natural-complete" }), { action: "none" });
  assert.deepEqual(planAutoRestart({ ...complete, elapsedSeconds: 1499 }, { enabled: true, source: "natural-complete" }), { action: "none" });
  assert.deepEqual(planAutoRestart({ ...complete, mode: "short", targetSeconds: 300, elapsedSeconds: 300 }, { enabled: true, source: "natural-complete" }), { action: "none" });
  assert.deepEqual(planAutoRestart({ ...complete, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 7200 }, { enabled: true, source: "natural-complete" }), { action: "none" });
});

test("countdown remaining shows full seconds first and clamps at zero", () => {
  const deadline = 100_000;
  assert.equal(autoRestartCountdownRemaining(deadline, deadline - 5000), 5);
  assert.equal(autoRestartCountdownRemaining(deadline, deadline - 4999), 5);
  assert.equal(autoRestartCountdownRemaining(deadline, deadline - 4000), 4);
  assert.equal(autoRestartCountdownRemaining(deadline, deadline - 1), 1);
  assert.equal(autoRestartCountdownRemaining(deadline, deadline), 0);
  assert.equal(autoRestartCountdownRemaining(deadline, deadline + 60_000), 0);
  assert.equal(autoRestartCountdownRemaining(Number.NaN, deadline), 0);
});
