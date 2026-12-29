import test from "node:test";
import assert from "node:assert/strict";
import { clampVolume, fadeCurve, SOUNDSCAPES } from "../src/engine/soundscape.js";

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

test("crossfade curve is equal-power: endpoints exact, midpoint keeps loudness", () => {
  const fadeOut = fadeCurve(0.5, 0);
  const fadeIn = fadeCurve(0, 0.5);
  assert.equal(fadeOut[0], 0.5);
  assert.equal(fadeOut[fadeOut.length - 1], 0);
  assert.equal(fadeIn[0], 0);
  assert.equal(fadeIn[fadeIn.length - 1], 0.5);
  // Halfway through a crossfade the two gains' power sums to the target's,
  // so perceived loudness does not dip like it would with linear ramps.
  const mid = Math.floor(fadeOut.length / 2);
  const power = fadeOut[mid] ** 2 + fadeIn[mid] ** 2;
  assert.ok(Math.abs(power - 0.25) < 0.02, `midpoint power ${power}`);
  assert.deepEqual([...fadeCurve(2, -1, 2)], [1, 0]);
});

import { soundscapeFileUrl } from "../src/engine/soundscape.js";
import { readFileSync, existsSync } from "node:fs";

test("every profile maps to a bundled real-recording loop file", () => {
  for (const item of SOUNDSCAPES) {
    assert.equal(soundscapeFileUrl(item.id), `soundscapes/${item.id}.opus`);
  }
  for (const item of SOUNDSCAPES) {
    const data = readFileSync(new URL(`../scripts/soundscape-data-${item.id}.mjs`, import.meta.url), "utf8");
    assert.ok(data.includes("export const chunks"), item.id);
  }
  const credits = readFileSync(new URL("../docs/SOUNDSCAPE_CREDITS.md", import.meta.url), "utf8");
  for (const name of ["Luftrum", "Kai Engel", "Scott Buckley", "Gravity Sound", "Glaneur de sons"]) {
    assert.ok(credits.includes(name), `credit for ${name}`);
  }
  assert.ok(existsSync(new URL("../scripts/generate-soundscapes.mjs", import.meta.url)));
});
