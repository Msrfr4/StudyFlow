// Pure helpers for the optional Gemini study assistant.
// No network, storage, or DOM access here so every rule is unit-testable.

// Bounds for what is sent to the API. The full conversation stays visible
// locally; only the most recent slice is transmitted so cost and latency
// do not grow without limit as a conversation gets longer.
export const HISTORY_MAX_MESSAGES = 20;
export const HISTORY_MAX_CHARS = 24000;
export const CHAT_TIMEOUT_MS = 60000;
export const TRANSLATE_TIMEOUT_MS = 30000;

// Current stable Gemini model IDs. The previous gemini-2.5-flash/pro IDs
// were deprecated and return 404 ("no longer available to new users") for
// newly created projects/keys, so keep this list on current models.
export const GEMINI_MODELS = [
  { id: "gemini-3.5-flash-lite", label: "Gemini Flash-Lite · fast" },
  { id: "gemini-3.8-flash", label: "Gemini Flash · advanced" },
];
export const DEFAULT_GEMINI_MODEL = GEMINI_MODELS[0].id;

/**
 * Return the most recent messages that fit the message/char budget.
 * The final message is always included, even if it alone exceeds the
 * char budget, so the user's current question is never dropped.
 */
export function capHistory(messages, maxMessages = HISTORY_MAX_MESSAGES, maxChars = HISTORY_MAX_CHARS) {
  if (!Array.isArray(messages) || messages.length === 0) return [];
  const kept = [];
  let chars = 0;
  for (let i = messages.length - 1; i >= 0 && kept.length < maxMessages; i -= 1) {
    const text = typeof messages[i]?.text === "string" ? messages[i].text : "";
    if (kept.length > 0 && chars + text.length > maxChars) break;
    kept.unshift(messages[i]);
    chars += text.length;
  }
  return kept;
}

export function buildRequestBody(messages, instruction) {
  return {
    systemInstruction: { parts: [{ text: instruction }] },
    contents: capHistory(messages).map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    generationConfig: { maxOutputTokens: 4096 },
  };
}

/**
 * Extract a safe, short detail string from a Gemini error body.
 * Accepts the parsed JSON body (or a raw string) and returns "" when there
 * is nothing usable. The detail is sanitized: control characters removed,
 * whitespace collapsed, anything key-shaped redacted, length capped — it is
 * shown to the user, never logged with the API key.
 */
export function extractErrorDetail(body) {
  let message = "";
  if (typeof body === "string") message = body;
  else if (body && typeof body === "object") {
    message = body.error?.message ?? body.message ?? "";
  }
  if (typeof message !== "string") return "";
  const clean = message
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted]")
    .replace(/([?&]key=)[^&\s]+/gi, "$1[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  return clean.length > 200 ? `${clean.slice(0, 197).trimEnd()}…` : clean;
}

export function mapHttpError(status, body) {
  const detail = extractErrorDetail(body);
  const suffix = detail ? ` (${detail})` : "";
  if (status === 400 || status === 403) return `Check your API key and model access.${suffix}`;
  if (status === 404) {
    return `That Gemini model is not available for your API key/project. Pick the other model in AI settings, or check model access in Google AI Studio.${suffix}`;
  }
  if (status === 429) return `Rate limit or quota reached. Try again later.${suffix}`;
  if (status >= 500) return `Gemini is having trouble right now. Try again in a moment.${suffix}`;
  return `Gemini request failed (${status}).${suffix}`;
}

/**
 * Turn a thrown fetch error into a user-facing message.
 * kind: "timeout" | "cancelled" | "network" | "other"
 */
export function describeRequestError(error, kind) {
  if (kind === "timeout") return "The request timed out. Check your connection and try again.";
  if (kind === "cancelled") return "Request cancelled.";
  if (error instanceof TypeError) {
    // fetch() rejects with TypeError for DNS/offline/CORS failures; the raw
    // browser message ("Failed to fetch") means nothing to users.
    return "Could not reach Gemini. Check your internet connection and try again.";
  }
  return error instanceof Error && error.message ? error.message : "Request failed. Try again.";
}

export function extractReplyText(data) {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return "";
  return parts
    .filter((p) => p && !p.thought)
    .map((p) => (typeof p.text === "string" ? p.text : ""))
    .join("\n")
    .trim();
}

/**
 * Minimal, safe Markdown subset for AI replies: fenced code blocks,
 * bullet/numbered lists, paragraphs. Returns plain data blocks; the UI
 * renders them as React elements, so model output can never inject HTML.
 */
export function parseMarkdownLite(text) {
  const blocks = [];
  const lines = String(text ?? "").split("\n");
  let paragraph = [];
  let list = null;
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };
  const flushList = () => {
    if (list) blocks.push({ type: "list", ordered: list.ordered, items: list.items });
    list = null;
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      flushParagraph(); flushList();
      const code = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { code.push(lines[i]); i += 1; }
      blocks.push({ type: "code", lang: fence[1] || "", text: code.join("\n") });
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (bullet || numbered) {
      flushParagraph();
      const ordered = Boolean(numbered);
      if (!list || list.ordered !== ordered) { flushList(); list = { ordered, items: [] }; }
      list.items.push((bullet || numbered)[1]);
      continue;
    }
    if (!line.trim()) { flushParagraph(); flushList(); continue; }
    flushList();
    paragraph.push(line);
  }
  flushParagraph(); flushList();
  return blocks;
}

/**
 * Validate an AI session snapshot received from Rust (initial
 * get_ai_session read or an ai-session-changed event targeted at the
 * mini-translator window). Returns { key, model, version } or null for
 * anything malformed. An empty key is valid — it means the key was
 * cleared in Settings and the mini window must drop its copy. A missing
 * or blank model falls back to the default model. The key itself is
 * never logged or persisted by callers; it only lives in memory.
 */
export function normalizeAiSession(payload) {
  if (!payload || typeof payload !== "object") return null;
  const { key, model, version } = payload;
  if (typeof key !== "string") return null;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 0) return null;
  return {
    key,
    model: typeof model === "string" && model.trim() ? model : DEFAULT_GEMINI_MODEL,
    version,
  };
}

/**
 * Version guard for AI session sync. Rust increments the version on every
 * set_ai_session from the main window. The mini-translator subscribes to
 * change events before its initial read, so an event can legitimately
 * arrive before (and be newer than) the initial snapshot; accept()
 * returns true only for a version newer than everything applied so far,
 * which makes that race — and duplicate/out-of-order deliveries — safe.
 */
export function createAiSessionTracker() {
  let appliedVersion = -1;
  return {
    accept(version) {
      if (typeof version !== "number" || version <= appliedVersion) return false;
      appliedVersion = version;
      return true;
    },
    get appliedVersion() {
      return appliedVersion;
    },
  };
}

/** Inline tokens: **bold** and `code`. Everything else stays literal text. */
export function parseInline(text) {
  const tokens = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  for (const match of String(text ?? "").matchAll(pattern)) {
    if (match.index > last) tokens.push({ type: "text", text: text.slice(last, match.index) });
    const raw = match[0];
    if (raw.startsWith("**")) tokens.push({ type: "bold", text: raw.slice(2, -2) });
    else tokens.push({ type: "code", text: raw.slice(1, -1) });
    last = match.index + raw.length;
  }
  if (last < String(text ?? "").length) tokens.push({ type: "text", text: String(text).slice(last) });
  return tokens;
}
