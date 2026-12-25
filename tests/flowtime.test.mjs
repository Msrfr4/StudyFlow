import test from "node:test";
import assert from "node:assert/strict";
import { flowtimeBreakSuggestionMinutes } from "../src/engine/flowtime.js";

test("Flowtime does not suggest a break for a very short session", () => {
  assert.equal(flowtimeBreakSuggestionMinutes(14 * 60 + 59), 0);
});

test("Flowtime suggests a minimum five-minute break after fifteen minutes", () => {
  assert.equal(flowtimeBreakSuggestionMinutes(15 * 60), 5);
  assert.equal(flowtimeBreakSuggestionMinutes(24 * 60), 5);
});

test("Flowtime adds five minutes for each complete twenty-five-minute interval", () => {
  assert.equal(flowtimeBreakSuggestionMinutes(25 * 60), 5);
  assert.equal(flowtimeBreakSuggestionMinutes(50 * 60), 10);
  assert.equal(flowtimeBreakSuggestionMinutes(75 * 60), 15);
});

test("Flowtime break suggestion is capped at twenty minutes", () => {
  assert.equal(flowtimeBreakSuggestionMinutes(100 * 60), 20);
  assert.equal(flowtimeBreakSuggestionMinutes(5 * 60 * 60), 20);
});
