import test from "node:test";
import assert from "node:assert/strict";
import { playTimerAlert } from "../src/engine/timer-alert.js";

function fakeAudioContext() {
  const events = [];
  const context = {
    currentTime: 4,
    destination: {},
    createOscillator() {
      const oscillator = {
        type: "",
        frequency: { setValueAtTime: (value, time) => events.push(["frequency", value, time]) },
        connect: () => {},
        start: time => events.push(["start", time]),
        stop: time => events.push(["stop", time]),
      };
      events.push(["oscillator", oscillator]);
      return oscillator;
    },
    createGain() {
      return {
        gain: {
          setValueAtTime: (value, time) => events.push(["gain-start", value, time]),
          exponentialRampToValueAtTime: (value, time) => events.push(["gain-ramp", value, time]),
        },
        connect: () => {},
      };
    },
  };
  return { context, events };
}

test("timer alert safely handles unavailable audio", () => {
  assert.equal(playTimerAlert(null), false);
  assert.equal(playTimerAlert({}), false);
});

test("timer alert plays a short rising three-note chime", () => {
  const { context, events } = fakeAudioContext();
  assert.equal(playTimerAlert(context), true);

  const frequencies = events.filter(event => event[0] === "frequency").map(event => event[1]);
  const starts = events.filter(event => event[0] === "start").map(event => event[1]);
  const stops = events.filter(event => event[0] === "stop").map(event => event[1]);

  assert.deepEqual(frequencies, [784, 988, 1174.66]);
  assert.deepEqual(starts, [4, 4.2, 4.4]);
  assert.deepEqual(stops, [4.6, 4.8, 5]);
});
