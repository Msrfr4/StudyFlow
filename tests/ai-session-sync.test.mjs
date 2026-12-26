import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Wiring regressions for the Gemini session sync (P2), request
// cancellation (P3), and settings sheet (P5). The pure logic is covered
// in study-ai.test.mjs / ai-request.test.mjs; these guard the cross-file
// contracts that unit tests cannot reach without a Tauri runtime.

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const studyAI = read("src/features/StudyAI.tsx");
const miniWindows = read("src/features/MiniWindows.tsx");
const libRs = read("src-tauri/src/lib.rs");
const appCss = read("src/styles/app.css");
const mobileCss = read("src/styles/mobile.css");

test("Rust delivers key changes only to the mini-translator window", () => {
  assert.match(libRs, /emit_to\(\s*tauri::EventTarget::window\("mini-translator"\),\s*"ai-session-changed"/);
  // The key must never be broadcast to every window.
  assert.doesNotMatch(libRs, /\.emit\("ai-session-changed"/);
});

test("Rust restricts session writes to main and reads to mini-translator", () => {
  assert.match(libRs, /fn ai_session_write_allowed\(label: &str\) -> bool \{\s*label == "main"/);
  assert.match(libRs, /fn ai_session_read_allowed\(label: &str\) -> bool \{\s*label == "mini-translator"/);
  assert.match(libRs, /if !ai_session_write_allowed\(window\.label\(\)\)/);
  assert.match(libRs, /if !ai_session_read_allowed\(window\.label\(\)\)/);
});

test("mini translator subscribes before its initial session read", () => {
  const listenAt = miniWindows.indexOf('listen("ai-session-changed"');
  const readAt = miniWindows.indexOf('invoke("get_ai_session")');
  assert.ok(listenAt >= 0, "mini translator must listen for ai-session-changed");
  assert.ok(readAt > listenAt, "initial read must happen after subscribing");
  assert.match(miniWindows, /createAiSessionTracker\(\)/);
  assert.match(miniWindows, /normalizeAiSession\(payload\)/);
  // Cleared keys (empty string) must be applied, not ignored.
  assert.doesNotMatch(miniWindows, /if \(session\?\.key\)/);
});

test("main-window updates sync to Rust; mini-window applies do not sync back", () => {
  const setBody = studyAI.slice(studyAI.indexOf("export function setSessionAI"), studyAI.indexOf("export function updateSessionAI"));
  assert.doesNotMatch(setBody, /syncSessionToRust/);
  const updateBody = studyAI.slice(studyAI.indexOf("export function updateSessionAI"), studyAI.indexOf("export function useSessionAI"));
  assert.match(updateBody, /syncSessionToRust\(\)/);
});

test("main window load clears any stale Rust session copy", () => {
  assert.match(studyAI, /!new URLSearchParams\(window\.location\.search\)\.has\("mini"\)/);
});

test("the session key is never persisted to web storage", () => {
  // (Persona prompt storage is allowed; the Gemini key is not.)
  assert.doesNotMatch(studyAI, /localStorage\.setItem\([^)]*(sessionKey|draftKey|api[-_ ]?key)/i);
  assert.doesNotMatch(miniWindows, /localStorage\.(getItem|setItem|removeItem)/);
});

test("chat and translator abort in-flight requests through the gate", () => {
  // Definition + AIChatPage + FocusTranslator.
  assert.ok((studyAI.match(/useRequestGate\(\)/g) || []).length >= 3);
  assert.match(studyAI, /gate\.deactivate\(\)/);
  assert.match(studyAI, /onClick=\{\(\)=>gate\.cancel\(\)\}/);
  assert.match(studyAI, /if \(gate\.isCurrent\(token\)\) setError/);
  // Draft survives cancel/unmount; only a successful send clears it.
  assert.match(studyAI, /let chatDraft = ""/);
  assert.match(studyAI, /useState\(chatDraft\)/);
});

test("AI chat settings button opens a real dialog sheet", () => {
  assert.match(studyAI, /aria-haspopup="dialog"/);
  assert.match(studyAI, /role="dialog" aria-modal="true"/);
  assert.match(studyAI, /event\.key === "Escape"/);
  assert.match(studyAI, /returnFocusRef/);
  assert.match(studyAI, /<GeminiSettings\/>/);
});

test("key field is hidden by default with an explicit show toggle", () => {
  assert.match(studyAI, /const \[showKey, setShowKey\] = useState\(false\)/);
  assert.match(studyAI, /type=\{showKey \? "text" : "password"\}/);
});

test("settings save/update and clear give feedback from one shared form", () => {
  assert.match(studyAI, /session\.key\.trim\(\) \? "Update" : "Save"/);
  assert.match(studyAI, /Clear key/);
  assert.match(studyAI, /role="status"/);
  assert.match(studyAI, /Unsaved changes/);
});

test("dead ai-settings-panel CSS is gone, sheet CSS exists", () => {
  assert.doesNotMatch(appCss, /ai-settings-panel/);
  assert.doesNotMatch(mobileCss, /ai-settings-panel/);
  assert.match(appCss, /\.ai-sheet\{/);
  assert.match(appCss, /max-height:92dvh/);
});
