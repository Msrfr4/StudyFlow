import test from "node:test";
import assert from "node:assert/strict";
import { suggestFlowtimeBreakMinutes } from "../src/engine/flowtime.js";

test("Flowtime break suggestions scale at one minute per five minutes", () => {
  assert.equal(suggestFlowtimeBreakMinutes(25 * 60), 5);
  assert.equal(suggestFlowtimeBreakMinutes(50 * 60), 10);
  assert.equal(suggestFlowtimeBreakMinutes(75 * 60), 15);
});

test("Flowtime break suggestions are bounded to twenty minutes", () => {
  assert.equal(suggestFlowtimeBreakMinutes(180 * 60), 20);
});

test("short or invalid Flowtime sessions do not suggest a break", () => {
  assert.equal(suggestFlowtimeBreakMinutes(299), 0);
  assert.equal(suggestFlowtimeBreakMinutes(0), 0);
  assert.equal(suggestFlowtimeBreakMinutes(Number.NaN), 0);
});
