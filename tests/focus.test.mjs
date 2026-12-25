import test from "node:test";
import assert from "node:assert/strict";
import { checkpointFocusState, elapsedFocusSeconds, recoverFocusState } from "../src/engine/focus.js";

const base = { taskId: "task-1", mode: "pomodoro", targetSeconds: 1500, elapsedSeconds: 120, running: true, startedAt: 100_000, firstStartedAt: 90_000 };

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


test("Flowtime counts upward without an artificial target", () => {
  const flowtime = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 120 };
  assert.equal(elapsedFocusSeconds(flowtime, 130_500), 150);
});

test("Flowtime checkpoints preserve open-ended elapsed time", () => {
  const flowtime = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 120 };
  const checkpoint = checkpointFocusState(flowtime, 130_500);
  assert.equal(checkpoint.elapsedSeconds, 150);
  assert.equal(checkpoint.startedAt, 130_500);
});

test("Flowtime recovery includes short gaps without capping elapsed time", () => {
  const flowtime = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 120 };
  const recovered = recoverFocusState(flowtime, 130_000);
  assert.equal(recovered.elapsedSeconds, 150);
  assert.equal(recovered.running, false);
  assert.equal(recovered.needsRecovery, true);
});

test("Flowtime recovery does not count long untrusted gaps", () => {
  const flowtime = { ...base, mode: "flowtime", targetSeconds: 0, elapsedSeconds: 120 };
  const recovered = recoverFocusState(flowtime, 700_000);
  assert.equal(recovered.elapsedSeconds, 120);
  assert.equal(recovered.recoveryGapSeconds, 600);
});
