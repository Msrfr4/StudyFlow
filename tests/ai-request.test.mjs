import test from "node:test";
import assert from "node:assert/strict";
import { createRequestGate } from "../src/engine/ai-request.js";

test("manual cancel aborts the signal but keeps the token current", () => {
  const gate = createRequestGate();
  const { token, signal } = gate.start();
  assert.equal(signal.aborted, false);
  gate.cancel();
  assert.equal(signal.aborted, true);
  // The component must still show "Request cancelled." and keep its
  // draft, so the token stays current after a manual cancel.
  assert.equal(gate.isCurrent(token), true);
});

test("unmount (deactivate) aborts and invalidates the in-flight token", () => {
  const gate = createRequestGate();
  const { token, signal } = gate.start();
  gate.deactivate();
  assert.equal(signal.aborted, true);
  assert.equal(gate.isCurrent(token), false);
  assert.equal(gate.active, false);
});

test("activate re-arms the gate after a StrictMode-style remount", () => {
  const gate = createRequestGate();
  const first = gate.start();
  gate.deactivate();
  gate.activate();
  // The pre-unmount token stays invalid; new requests work normally.
  assert.equal(gate.isCurrent(first.token), false);
  const second = gate.start();
  assert.equal(second.signal.aborted, false);
  assert.equal(gate.isCurrent(second.token), true);
});

test("starting a new request aborts and supersedes the previous one", () => {
  const gate = createRequestGate();
  const first = gate.start();
  const second = gate.start();
  assert.equal(first.signal.aborted, true);
  assert.equal(gate.isCurrent(first.token), false);
  assert.equal(gate.isCurrent(second.token), true);
});

test("finish only clears the controller for its own token", () => {
  const gate = createRequestGate();
  const first = gate.start();
  const second = gate.start();
  gate.finish(first.token); // stale finish must not clear the live request
  gate.cancel();
  assert.equal(second.signal.aborted, true);
  gate.finish(second.token);
  gate.cancel(); // nothing in flight: harmless no-op
});

test("cancel and deactivate are safe with no request in flight", () => {
  const gate = createRequestGate();
  gate.cancel();
  gate.deactivate();
  gate.deactivate();
  assert.equal(gate.active, false);
});
