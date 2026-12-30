import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  normalizeLanguage, languageDirection, languageLocale, translateText,
} from "../src/engine/i18n.js";

const ar = JSON.parse(fs.readFileSync(new URL("../src/engine/ar.json", import.meta.url), "utf8"));

test("English is the default language", () => {
  assert.equal(normalizeLanguage(undefined), "en");
  assert.equal(normalizeLanguage("fr"), "en");
  assert.equal(normalizeLanguage("ar"), "ar");
  assert.equal(languageDirection("en"), "ltr");
  assert.equal(languageDirection("ar"), "rtl");
  assert.equal(languageLocale("ar"), "ar-EG-u-nu-latn");
});

test("core interface strings have Arabic translations", () => {
  for (const key of ["Dashboard", "Focus room", "Translator", "Study planner",
    "My tasks", "Calendar", "Subjects", "Exams & deadlines", "Statistics",
    "Settings", "Language", "Interface language", "App tour", "Start tour"]) {
    assert.ok(ar[key], `missing Arabic for ${key}`);
    assert.notEqual(ar[key], key, key);
  }
});

test("dictionary is broad and values are non-empty", () => {
  assert.ok(Object.keys(ar).length >= 1000, Object.keys(ar).length);
  for (const [key, value] of Object.entries(ar)) {
    assert.equal(typeof value, "string", key);
    assert.ok(value.trim().length > 0, key);
  }
});

test("dynamic counts and greetings translate", () => {
  assert.equal(translateText("5 tasks"), "5 مهمة");
  assert.equal(translateText("25 minutes"), "25 دقيقة");
  assert.equal(translateText("Step 2 of 12"), "الخطوة 2 من 12");
  assert.match(translateText("Good morning, Mohamed"), /صباح الخير/);
  assert.match(translateText("Wednesday, December 30"), /الأربعاء/);
  assert.equal(translateText("Mohamed"), "Mohamed"); // user content untouched
});
