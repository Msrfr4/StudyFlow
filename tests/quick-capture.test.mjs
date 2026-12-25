import test from "node:test";
import assert from "node:assert/strict";
import { parseQuickCapture, resolveQuickCaptureDueAt } from "../src/engine/quick-capture.js";

const now = new Date(2026, 11, 25, 12, 30, 0);
const dateKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");

test("plain task titles keep numbers and do not invent a deadline", () => {
  const parsed = parseQuickCapture("Chapter 3 review", now);
  assert.equal(parsed.title, "Chapter 3 review");
  assert.equal(parsed.dueAt, null);
  assert.equal(parsed.needsTimeClarification, false);
});

test("Arabic quick capture extracts tomorrow and asks whether 7 means AM or PM", () => {
  const parsed = parseQuickCapture("شيت 3 بكرة 7", now);
  assert.equal(parsed.title, "شيت 3");
  assert.equal(parsed.dueDate, "2026-12-26");
  assert.equal(parsed.hour, 7);
  assert.equal(parsed.needsTimeClarification, true);
  assert.equal(resolveQuickCaptureDueAt(parsed, "am") && new Date(resolveQuickCaptureDueAt(parsed, "am")).getHours(), 7);
  assert.equal(resolveQuickCaptureDueAt(parsed, "pm") && new Date(resolveQuickCaptureDueAt(parsed, "pm")).getHours(), 19);
});

test("Arabic-Indic digits and an Arabic PM marker produce an explicit time", () => {
  const parsed = parseQuickCapture("تسليم الواجب بكرة الساعة ٧ مساءً", now);
  assert.equal(parsed.title, "تسليم الواجب");
  assert.equal(parsed.needsTimeClarification, false);
  assert.equal(new Date(parsed.dueAt).getHours(), 19);
  assert.equal(new Date(parsed.dueAt).getDate(), 26);
});

test("Arabic evening marker works without the word for clock and with diacritics", () => {
  const parsed = parseQuickCapture("شيت 3 بكرة 7 مساءً", now);
  assert.equal(parsed.title, "شيت 3");
  assert.equal(parsed.needsTimeClarification, false);
  assert.equal(new Date(parsed.dueAt).getHours(), 19);
});

test("English tomorrow at 7pm is parsed without clarification", () => {
  const parsed = parseQuickCapture("Review chapter 4 tomorrow at 7pm", now);
  assert.equal(parsed.title, "Review chapter 4");
  assert.equal(parsed.needsTimeClarification, false);
  assert.equal(new Date(parsed.dueAt).getHours(), 19);
  assert.equal(dateKey(new Date(parsed.dueAt)), "2026-12-26");
});

test("a 24-hour time is unambiguous", () => {
  const parsed = parseQuickCapture("Submit lab tomorrow at 19:30", now);
  assert.equal(parsed.title, "Submit lab");
  assert.equal(parsed.needsTimeClarification, false);
  assert.equal(new Date(parsed.dueAt).getHours(), 19);
  assert.equal(new Date(parsed.dueAt).getMinutes(), 30);
});

test("a date without time is due at the end of that local day", () => {
  const parsed = parseQuickCapture("Read notes tomorrow", now);
  assert.equal(parsed.title, "Read notes");
  assert.equal(dateKey(new Date(parsed.dueAt)), "2026-12-26");
  assert.equal(new Date(parsed.dueAt).getHours(), 23);
  assert.equal(new Date(parsed.dueAt).getMinutes(), 59);
});

test("invalid time values are surfaced instead of silently accepted", () => {
  const parsed = parseQuickCapture("Read notes tomorrow at 27", now);
  assert.match(parsed.error, /valid time/i);
  assert.equal(parsed.dueAt, null);
});

test("empty input produces no task title", () => {
  const parsed = parseQuickCapture("   ", now);
  assert.equal(parsed.title, "");
  assert.equal(parsed.dueAt, null);
});

test("Arabic today phrases are supported", () => {
  const parsed = parseQuickCapture("مراجعة اليوم الساعة ٨ مساء", now);
  assert.equal(parsed.title, "مراجعة");
  assert.equal(dateKey(new Date(parsed.dueAt)), "2026-12-25");
  assert.equal(new Date(parsed.dueAt).getHours(), 20);
});

test("English next Monday is resolved to the next calendar week", () => {
  const parsed = parseQuickCapture("Review notes next Monday", now);
  assert.equal(parsed.title, "Review notes");
  assert.equal(parsed.dueDate, "2026-12-28");
});

test("an Arabic weekday with الجاي is understood", () => {
  const parsed = parseQuickCapture("راجع محاضرة الشبكات الاثنين الجاي", now);
  assert.equal(parsed.title, "راجع محاضرة الشبكات");
  assert.equal(parsed.dueDate, "2026-12-28");
});

test("a weekday without next means the nearest occurrence, including today", () => {
  const friday = new Date(2026, 11, 25, 9, 0, 0);
  const parsed = parseQuickCapture("Finish the worksheet Friday", friday);
  assert.equal(parsed.title, "Finish the worksheet");
  assert.equal(parsed.dueDate, "2026-12-25");
});

test("the day-after-tomorrow phrase has the correct offset", () => {
  const parsed = parseQuickCapture("Finish worksheet day after tomorrow", now);
  assert.equal(parsed.title, "Finish worksheet");
  assert.equal(parsed.dueDate, "2026-12-27");
});
