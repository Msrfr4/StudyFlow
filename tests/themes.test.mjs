import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { THEMES, normalizeTheme, isLightTheme, toggledTheme } from "../src/engine/themes.js";

test("themes: unique ids, swatches, dark+light variety", () => {
  assert.equal(new Set(THEMES.map((t) => t.id)).size, THEMES.length);
  assert.equal(THEMES.length, 12);
  assert.ok(THEMES.filter((t) => t.mode === "light").length >= 3);
  for (const t of THEMES) assert.ok(t.description.length > 5);
  for (const t of THEMES) assert.equal(t.swatch.length, 3);
});

test("normalize + toggle pairs", () => {
  assert.equal(normalizeTheme("fjord"), "fjord");
  assert.equal(normalizeTheme("dark"), "deep-tide");
  assert.equal(normalizeTheme("light"), "paper");
  assert.equal(normalizeTheme("bogus"), "deep-tide");
  assert.equal(normalizeTheme(null), "deep-tide");
  assert.equal(toggledTheme("deep-tide"), "paper");
  assert.equal(toggledTheme("paper"), "deep-tide");
  assert.equal(toggledTheme("fjord"), "paper");
  assert.equal(isLightTheme("paper"), true);
  assert.equal(isLightTheme("obsidian"), false);
});

test("every theme id has a CSS variable block", () => {
  const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  for (const t of THEMES) {
    
    assert.ok(css.includes(`[data-theme="${t.id}"]`), `missing CSS for ${t.id}`);
  }
});
