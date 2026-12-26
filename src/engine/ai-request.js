// Pure request-lifecycle gate for the optional Gemini features.
//
// One gate per mounted component. It owns the AbortController for the
// in-flight request and a monotonically increasing token so async
// completions can tell whether they still belong to the mounted
// component:
//
// - start() begins a request (aborting any previous one) and returns
//   { token, signal } to hand to fetch/generate.
// - cancel() is the manual "Cancel" button: it aborts the request but
//   keeps the token current, so the component still shows the
//   "Request cancelled." feedback and keeps the user's draft.
// - deactivate() is unmount: it aborts the request AND invalidates the
//   token, so a late resolve/reject/finally must not touch state.
// - activate() re-arms the gate after deactivate(). React StrictMode
//   mounts, unmounts, and remounts effects in development; without
//   re-arming, the first simulated unmount would brick the component.
//
// No DOM, network, or storage access here so every rule is unit-testable.
export function createRequestGate() {
  let sequence = 0;
  let controller = null;
  let active = true;

  return {
    start() {
      controller?.abort();
      controller = new AbortController();
      sequence += 1;
      return { token: sequence, signal: controller.signal };
    },
    cancel() {
      controller?.abort();
    },
    deactivate() {
      active = false;
      sequence += 1; // invalidate any in-flight token
      controller?.abort();
      controller = null;
    },
    activate() {
      active = true;
    },
    isCurrent(token) {
      return active && token === sequence;
    },
    // Clear the controller once its request settles, but only if a newer
    // request has not already replaced it.
    finish(token) {
      if (token === sequence) controller = null;
    },
    get active() {
      return active;
    },
  };
}
