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

test("user content is never phrase-translated", () => {
  // Whole-word only: "Manage" must not rewrite "Management".
  assert.equal(translateText("Management"), "Management");
  // Quoted user titles in dialogs stay verbatim; UI around them translates.
  assert.match(translateText("Delete the step “Project Management”?"), /Project Management/);
  assert.match(translateText("Remove “English Study Mix” from this device?"), /English Study Mix/);
  // Delete/Edit/Close keep the user suffix verbatim.
  assert.equal(translateText("Delete Project Management"), "حذف Project Management");
  assert.equal(translateText("Edit English"), "تعديل English");
});

test("user-content render paths are marked data-no-translate", () => {
  const app = fs.readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const ambience = fs.readFileSync(new URL("../src/features/AmbiencePlayer.tsx", import.meta.url), "utf8");
  const select = fs.readFileSync(new URL("../src/features/SelectField.tsx", import.meta.url), "utf8");
  assert.match(app, /function UserText/);
  for (const expr of ["{s.name}", "{task.title}", "{exam.title}", "{topic.title}",
    "{item.content}", "{resumeTask.resume_point}", "{row.name}"]) {
    assert.ok(app.includes(`<UserText>${expr}</UserText>`), expr);
  }
  assert.match(app, /label:s\.name,noTranslate:true/);
  assert.match(app, /label:t\.title,[^}]*noTranslate:true/);
  assert.match(ambience, /data-no-translate dir="auto">\{track\.title\}/);
  assert.match(select, /option\.noTranslate/);
});

test("statistics insights translate as whole Arabic templates", () => {
  assert.equal(translateText("Robotics took 54% of your focus this week"), "Robotics: 54% من تركيزك هذا الأسبوع");
  assert.equal(translateText("356 minutes across 15 sessions in the last 7 days."), "356 دقيقة في 15 جلسة خلال آخر 7 أيام.");
  assert.equal(translateText("Unassigned"), "بدون مادة");
  assert.equal(translateText("this week"), "هذا الأسبوع");
  assert.equal(translateText("all time"), "كل الوقت");
  assert.equal(translateText("vs 0"), "مقابل 0");
});
