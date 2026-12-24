import test from "node:test";
import assert from "node:assert/strict";
import { clampVolume, SOUNDSCAPES } from "../src/engine/soundscape.js";

test("soundscape volume is clamped to the safe 0-1 range", () => {
  assert.equal(clampVolume(-2), 0);
  assert.equal(clampVolume(0.42), 0.42);
  assert.equal(clampVolume(4), 1);
  assert.equal(clampVolume(Number.NaN), 0);
});

test("ambient library contains eight original offline profiles including piano, fireplace, wind, and night", () => {
  assert.deepEqual(SOUNDSCAPES.map(item => item.id), ["rain", "ocean", "forest", "soft-keys", "piano", "fireplace", "wind", "night"]);
  assert.ok(SOUNDSCAPES.every(item => item.label && item.subtitle));
});
