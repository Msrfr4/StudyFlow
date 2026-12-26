import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  parsePersonaJson, validatePersona, personaToJson, composeSystemInstruction,
  PERSONA_MAX_FILE_BYTES, PERSONA_MAX_PROMPT_CHARS,
} from "../src/engine/persona.js";

// Shape of the real sample Mohamed supplied (Luna-persona.json): name,
// description, system_prompt, plus an extra numeric "version" field that
// must be tolerated, not rejected.
const sample = {
  description: "Luna persona for StudyFlow AI chat — a study teammate style prompt. This is a persona prompt running on the configured AI model, not the real Luna assistant.",
  name: "Luna",
  system_prompt: "You are Luna, Mohamed's study teammate inside StudyFlow. You are a persona prompt running on the configured AI model, not the real Luna assistant; never claim to be her, and say so plainly if asked.",
  version: 1,
};

test("accepts the Luna sample shape, ignoring the extra version field", () => {
  const result = parsePersonaJson(JSON.stringify(sample));
  assert.equal(result.ok, true);
  assert.equal(result.persona.name, "Luna");
  assert.match(result.persona.systemPrompt, /persona prompt/);
  assert.equal(result.persona.description, sample.description);
});

test("validates the supplied Luna-persona.json file when present", () => {
  const path = new URL("../../Luna-persona.json", import.meta.url);
  if (!existsSync(path)) return; // sample lives outside the repo
  const result = parsePersonaJson(readFileSync(path, "utf8"));
  assert.equal(result.ok, true, result.ok ? "" : result.error);
  assert.equal(result.persona.name, "Luna");
});

test("trims fields and defaults a missing description to empty", () => {
  const result = validatePersona({ name: "  Coach  ", system_prompt: "  Be direct.  " });
  assert.deepEqual(result, { ok: true, persona: { name: "Coach", description: "", systemPrompt: "Be direct." } });
});

test("rejects non-objects, arrays, and invalid JSON", () => {
  for (const bad of ["", "   ", "not json", "[]", "42", "\"text\"", "null"]) {
    assert.equal(parsePersonaJson(bad).ok, false, JSON.stringify(bad));
  }
  assert.equal(validatePersona(null).ok, false);
  assert.equal(validatePersona([{ name: "x", system_prompt: "y" }]).ok, false);
});

test("rejects missing, empty, or wrongly-typed fields", () => {
  const cases = [
    { system_prompt: "hi" },
    { name: "", system_prompt: "hi" },
    { name: "   ", system_prompt: "hi" },
    { name: 7, system_prompt: "hi" },
    { name: "A" },
    { name: "A", system_prompt: "" },
    { name: "A", system_prompt: "   " },
    { name: "A", system_prompt: ["hi"] },
    { name: "A", description: 3, system_prompt: "hi" },
  ];
  for (const bad of cases) assert.equal(validatePersona(bad).ok, false, JSON.stringify(bad));
});

test("enforces name, description, prompt, and file-size caps", () => {
  assert.equal(validatePersona({ name: "n".repeat(81), system_prompt: "hi" }).ok, false);
  assert.equal(validatePersona({ name: "A", description: "d".repeat(501), system_prompt: "hi" }).ok, false);
  assert.equal(validatePersona({ name: "A", system_prompt: "p".repeat(PERSONA_MAX_PROMPT_CHARS + 1) }).ok, false);
  assert.equal(validatePersona({ name: "A", system_prompt: "p".repeat(PERSONA_MAX_PROMPT_CHARS) }).ok, true);
  const oversized = JSON.stringify({ name: "A", system_prompt: "hi", pad: "x".repeat(PERSONA_MAX_FILE_BYTES) });
  const result = parsePersonaJson(oversized);
  assert.equal(result.ok, false);
  assert.match(result.error, /KB or smaller/);
});

test("persona round-trips through personaToJson", () => {
  const first = parsePersonaJson(JSON.stringify(sample));
  const second = parsePersonaJson(personaToJson(first.persona));
  assert.deepEqual(second, first);
});

test("composeSystemInstruction keeps base guardrails and the honest label", () => {
  const base = "You are a helpful study tutor.";
  assert.equal(composeSystemInstruction(base, null), base);
  assert.equal(composeSystemInstruction(base, { name: "X", description: "", systemPrompt: "  " }), base);
  const composed = composeSystemInstruction(base, { name: "Luna", description: "", systemPrompt: "Teach one idea at a time." });
  assert.ok(composed.startsWith("Teach one idea at a time."));
  assert.match(composed, /user-imported persona prompt/);
  assert.ok(composed.endsWith(base));
});
