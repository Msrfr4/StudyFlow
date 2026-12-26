import test from "node:test";
import assert from "node:assert/strict";
import {
  capHistory, buildRequestBody, mapHttpError, describeRequestError,
  extractReplyText, extractErrorDetail, parseMarkdownLite, parseInline,
  normalizeAiSession, createAiSessionTracker,
  HISTORY_MAX_MESSAGES, HISTORY_MAX_CHARS, GEMINI_MODELS, DEFAULT_GEMINI_MODEL,
} from "../src/engine/study-ai.js";

const msg = (role, text) => ({ role, text });

test("history cap keeps only the most recent messages", () => {
  const many = Array.from({ length: 50 }, (_, i) => msg(i % 2 ? "model" : "user", `m${i}`));
  const capped = capHistory(many);
  assert.equal(capped.length, HISTORY_MAX_MESSAGES);
  assert.equal(capped.at(-1).text, "m49");
  assert.equal(capped[0].text, `m${50 - HISTORY_MAX_MESSAGES}`);
});

test("history cap enforces the character budget", () => {
  const big = [msg("user", "a".repeat(20000)), msg("model", "b".repeat(20000)), msg("user", "hi")];
  const capped = capHistory(big);
  assert.deepEqual(capped.map((m) => m.text.length), [20000, 2].slice(-capped.length));
  assert.ok(capped.reduce((n, m) => n + m.text.length, 0) <= HISTORY_MAX_CHARS || capped.length === 1);
  assert.equal(capped.at(-1).text, "hi");
});

test("history cap always keeps the final message even if oversized", () => {
  const capped = capHistory([msg("user", "x".repeat(HISTORY_MAX_CHARS + 5000))]);
  assert.equal(capped.length, 1);
});

test("request body caps history and carries the instruction", () => {
  const body = buildRequestBody([msg("user", "q1"), msg("model", "a1"), msg("user", "q2")], "Be helpful.");
  assert.equal(body.systemInstruction.parts[0].text, "Be helpful.");
  assert.deepEqual(body.contents.map((c) => c.role), ["user", "model", "user"]);
  assert.equal(body.contents[2].parts[0].text, "q2");
});

test("HTTP errors map to friendly messages", () => {
  assert.match(mapHttpError(400), /API key/);
  assert.match(mapHttpError(403), /API key/);
  assert.match(mapHttpError(429), /quota/i);
  assert.match(mapHttpError(503), /try again/i);
  assert.match(mapHttpError(404), /not available/);
});

test("network failures never surface the raw browser message", () => {
  const message = describeRequestError(new TypeError("Failed to fetch"));
  assert.doesNotMatch(message, /Failed to fetch/);
  assert.match(message, /internet connection/);
});

test("timeout and cancel have distinct messages", () => {
  assert.match(describeRequestError(new Error("aborted"), "timeout"), /timed out/);
  assert.match(describeRequestError(new Error("aborted"), "cancelled"), /cancelled/);
});

test("reply extraction skips thought parts and handles empty responses", () => {
  const data = { candidates: [{ content: { parts: [{ text: "thinking", thought: true }, { text: "Answer" }] } }] };
  assert.equal(extractReplyText(data), "Answer");
  assert.equal(extractReplyText({}), "");
  assert.equal(extractReplyText(null), "");
});

test("markdown lite parses code blocks, lists, and paragraphs as data", () => {
  const blocks = parseMarkdownLite("Intro **bold**\n\n- one\n- two\n\n```js\nconst x = 1;\n```\n\n1. first\n2. second");
  assert.deepEqual(blocks.map((b) => b.type), ["paragraph", "list", "code", "list"]);
  assert.equal(blocks[1].ordered, false);
  assert.deepEqual(blocks[1].items, ["one", "two"]);
  assert.equal(blocks[2].lang, "js");
  assert.equal(blocks[2].text, "const x = 1;");
  assert.equal(blocks[3].ordered, true);
});

test("markdown lite never produces HTML — markup stays literal text", () => {
  const blocks = parseMarkdownLite('<script>alert(1)</script> and <img src=x onerror=alert(1)>');
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, "paragraph");
  assert.match(blocks[0].text, /<script>/);
});

test("inline parser handles bold and code, leaves the rest literal", () => {
  const tokens = parseInline("Use **recursion** with `base case` <b>now</b>");
  assert.deepEqual(tokens.map((t) => t.type), ["text", "bold", "text", "code", "text"]);
  assert.equal(tokens[1].text, "recursion");
  assert.equal(tokens[3].text, "base case");
  assert.match(tokens[4].text, /<b>now<\/b>/);
});

test("model list uses current stable IDs, fast model is the default", () => {
  assert.deepEqual(GEMINI_MODELS.map((m) => m.id), ["gemini-3.5-flash-lite", "gemini-3.8-flash"]);
  assert.equal(DEFAULT_GEMINI_MODEL, "gemini-3.5-flash-lite");
  for (const m of GEMINI_MODELS) assert.doesNotMatch(m.label, /2\.5/);
});

test("404 surfaces the Gemini error detail with model guidance", () => {
  const body = { error: { code: 404, message: "models/gemini-2.5-flash is no longer available to new users.", status: "NOT_FOUND" } };
  const message = mapHttpError(404, body);
  assert.match(message, /not available for your API key/);
  assert.match(message, /no longer available to new users/);
});

test("error detail extraction sanitizes, redacts keys, and truncates", () => {
  assert.equal(extractErrorDetail(null), "");
  assert.equal(extractErrorDetail({}), "");
  assert.equal(extractErrorDetail({ error: { message: 42 } }), "");
  const dirty = extractErrorDetail({ error: { message: "bad\nkey " + "AI" + "zaSyA1234567890abcdefghij ?key=secret123 end" } });
  assert.doesNotMatch(dirty, /AIza|secret123|\n/);
  assert.match(dirty, /\[redacted\]/);
  const long = extractErrorDetail("x".repeat(500));
  assert.ok(long.length <= 200);
});

test("session snapshot normalization accepts a saved key and model", () => {
  assert.deepEqual(
    normalizeAiSession({ key: "abc", model: "gemini-3.8-flash", version: 3 }),
    { key: "abc", model: "gemini-3.8-flash", version: 3 },
  );
});

test("session snapshot normalization treats an empty key as cleared, not invalid", () => {
  assert.deepEqual(
    normalizeAiSession({ key: "", model: "gemini-3.8-flash", version: 4 }),
    { key: "", model: "gemini-3.8-flash", version: 4 },
  );
});

test("session snapshot normalization falls back to the default model", () => {
  assert.equal(normalizeAiSession({ key: "abc", model: "", version: 0 }).model, DEFAULT_GEMINI_MODEL);
  assert.equal(normalizeAiSession({ key: "abc", version: 0 }).model, DEFAULT_GEMINI_MODEL);
  assert.equal(normalizeAiSession({ key: "", model: "  ", version: 0 }).model, DEFAULT_GEMINI_MODEL);
});

test("session snapshot normalization rejects malformed payloads", () => {
  assert.equal(normalizeAiSession(null), null);
  assert.equal(normalizeAiSession("abc"), null);
  assert.equal(normalizeAiSession({ model: "m", version: 1 }), null);
  assert.equal(normalizeAiSession({ key: 42, model: "m", version: 1 }), null);
  assert.equal(normalizeAiSession({ key: "abc", model: "m" }), null);
  assert.equal(normalizeAiSession({ key: "abc", model: "m", version: -1 }), null);
  assert.equal(normalizeAiSession({ key: "abc", model: "m", version: 1.5 }), null);
  assert.equal(normalizeAiSession({ key: "abc", model: "m", version: "2" }), null);
});

test("session tracker accepts only strictly newer versions", () => {
  const tracker = createAiSessionTracker();
  assert.equal(tracker.accept(0), true); // initial snapshot, nothing saved yet
  assert.equal(tracker.accept(0), false); // duplicate delivery
  assert.equal(tracker.accept(2), true); // key saved in Settings
  assert.equal(tracker.accept(1), false); // stale initial read racing the event
  assert.equal(tracker.accept(2), false);
  assert.equal(tracker.accept(3), true); // key cleared
  assert.equal(tracker.appliedVersion, 3);
});

test("session tracker survives the subscribe-before-read race", () => {
  // Mini window subscribes first: a change event (v5) lands before the
  // initial get_ai_session read resolves with the older snapshot (v4).
  const tracker = createAiSessionTracker();
  assert.equal(tracker.accept(5), true);
  assert.equal(tracker.accept(4), false);
});

test("friendly mappings keep their guidance and append detail when present", () => {
  assert.match(mapHttpError(403, { error: { message: "API key not valid" } }), /Check your API key.*API key not valid/);
  assert.match(mapHttpError(429), /quota/i);
  assert.match(mapHttpError(500), /try again/i);
});
