// Pure helpers for the Translator page (features/Translator.tsx) and the
// hybrid online/offline engine (lib/translator.ts). No DOM, no storage
// globals — storage is injected so everything here is unit-testable
// under `node --test` (tests/translator.test.mjs).
//
// Online translation uses the anonymous MyMemory endpoint, which caps
// each request at 500 bytes, hence the sentence-aware byte chunking.
// Offline translation uses Mozilla Bergamot models: English <-> Arabic
// is bundled with the app, other pairs can be downloaded as packs.

export const AUTO_DETECT = "auto";

/** MyMemory anonymous per-request cap, in UTF-8 bytes. */
export const MYMEMORY_MAX_BYTES = 500;

/** Per-chunk MyMemory timeout; one slow chunk must not hang the page. */
export const ONLINE_CHUNK_TIMEOUT_MS = 6_000;

/**
 * Overall deadline for one translation request (online attempt plus
 * any offline fallback). Without it, a long text split into many
 * 500-byte chunks could take minutes at the per-chunk timeout.
 */
export const TRANSLATION_DEADLINE_MS = 30_000;

/** MyMemory chunks in flight at once: faster than sequential, still
 *  polite to the anonymous endpoint. Results keep chunk order. */
export const ONLINE_CHUNK_CONCURRENCY = 3;

/** Pairs whose Bergamot models ship inside the app (see
 *  scripts/fetch-bergamot.mjs, which pins their SHA-256 hashes). */
export const BUNDLED_PAIRS = ["en-ar", "ar-en"];

/**
 * Languages offered in the pickers. `onlineCode` is the MyMemory
 * langpair code when it differs from ours; `tts` is the BCP-47 tag
 * handed to speechSynthesis. The list is the ~30 common online
 * languages plus every language Mozilla publishes a Release
 * base-memory model for (so offline packs can be offered for them).
 */
export const LANGUAGES = [
  { code: "en", name: "English", native: "English", tts: "en-US" },
  { code: "ar", name: "Arabic", native: "العربية", tts: "ar-SA", rtl: true },
  { code: "es", name: "Spanish", native: "Español", tts: "es-ES" },
  { code: "fr", name: "French", native: "Français", tts: "fr-FR" },
  { code: "de", name: "German", native: "Deutsch", tts: "de-DE" },
  { code: "it", name: "Italian", native: "Italiano", tts: "it-IT" },
  { code: "pt", name: "Portuguese", native: "Português", tts: "pt-PT" },
  { code: "nl", name: "Dutch", native: "Nederlands", tts: "nl-NL" },
  { code: "ru", name: "Russian", native: "Русский", tts: "ru-RU" },
  { code: "uk", name: "Ukrainian", native: "Українська", tts: "uk-UA" },
  { code: "pl", name: "Polish", native: "Polski", tts: "pl-PL" },
  { code: "tr", name: "Turkish", native: "Türkçe", tts: "tr-TR" },
  { code: "fa", name: "Persian", native: "فارسی", tts: "fa-IR", rtl: true },
  { code: "ur", name: "Urdu", native: "اردو", tts: "ur-PK", rtl: true },
  { code: "hi", name: "Hindi", native: "हिन्दी", tts: "hi-IN" },
  { code: "bn", name: "Bengali", native: "বাংলা", tts: "bn-BD" },
  { code: "zh", name: "Chinese (Simplified)", native: "简体中文", tts: "zh-CN", onlineCode: "zh-CN" },
  { code: "zh_hant", name: "Chinese (Traditional)", native: "繁體中文", tts: "zh-TW", onlineCode: "zh-TW" },
  { code: "ja", name: "Japanese", native: "日本語", tts: "ja-JP" },
  { code: "ko", name: "Korean", native: "한국어", tts: "ko-KR" },
  { code: "sv", name: "Swedish", native: "Svenska", tts: "sv-SE" },
  { code: "no", name: "Norwegian", native: "Norsk", tts: "nb-NO", onlineCode: "nb" },
  { code: "da", name: "Danish", native: "Dansk", tts: "da-DK" },
  { code: "fi", name: "Finnish", native: "Suomi", tts: "fi-FI" },
  { code: "cs", name: "Czech", native: "Čeština", tts: "cs-CZ" },
  { code: "el", name: "Greek", native: "Ελληνικά", tts: "el-GR" },
  { code: "he", name: "Hebrew", native: "עברית", tts: "he-IL", rtl: true },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia", tts: "id-ID" },
  { code: "ms", name: "Malay", native: "Bahasa Melayu", tts: "ms-MY" },
  { code: "vi", name: "Vietnamese", native: "Tiếng Việt", tts: "vi-VN" },
  { code: "th", name: "Thai", native: "ไทย", tts: "th-TH" },
  { code: "ro", name: "Romanian", native: "Română", tts: "ro-RO" },
  { code: "hu", name: "Hungarian", native: "Magyar", tts: "hu-HU" },
  { code: "bg", name: "Bulgarian", native: "Български", tts: "bg-BG" },
  { code: "ca", name: "Catalan", native: "Català", tts: "ca-ES" },
  { code: "af", name: "Afrikaans", native: "Afrikaans", tts: "af-ZA" },
  { code: "az", name: "Azerbaijani", native: "Azərbaycan", tts: "az-AZ" },
  { code: "be", name: "Belarusian", native: "Беларуская", tts: "be-BY" },
  { code: "bs", name: "Bosnian", native: "Bosanski", tts: "bs-BA" },
  { code: "et", name: "Estonian", native: "Eesti", tts: "et-EE" },
  { code: "eu", name: "Basque", native: "Euskara", tts: "eu-ES" },
  { code: "gl", name: "Galician", native: "Galego", tts: "gl-ES" },
  { code: "hr", name: "Croatian", native: "Hrvatski", tts: "hr-HR" },
  { code: "is", name: "Icelandic", native: "Íslenska", tts: "is-IS" },
  { code: "lt", name: "Lithuanian", native: "Lietuvių", tts: "lt-LT" },
  { code: "lv", name: "Latvian", native: "Latviešu", tts: "lv-LV" },
  { code: "mr", name: "Marathi", native: "मराठी", tts: "mr-IN" },
  { code: "sk", name: "Slovak", native: "Slovenčina", tts: "sk-SK" },
  { code: "sl", name: "Slovenian", native: "Slovenščina", tts: "sl-SI" },
  { code: "sr", name: "Serbian", native: "Српски", tts: "sr-RS" },
  { code: "ta", name: "Tamil", native: "தமிழ்", tts: "ta-IN" },
  { code: "tl", name: "Tagalog", native: "Tagalog", tts: "fil-PH", onlineCode: "fil" },
  { code: "ug", name: "Uyghur", native: "ئۇيغۇرچە", tts: "ug-CN", rtl: true },
];

const LANGUAGE_BY_CODE = new Map(LANGUAGES.map((language) => [language.code, language]));

export function languageByCode(code) {
  return LANGUAGE_BY_CODE.get(code) || null;
}

export function languageName(code) {
  if (code === AUTO_DETECT) return "Detect language";
  return languageByCode(code)?.name || code;
}

export function isRtlLanguage(code) {
  return languageByCode(code)?.rtl === true;
}

/** Text direction for a language code, falling back to the text itself. */
export function directionFor(code, text = "") {
  if (code && code !== AUTO_DETECT) return isRtlLanguage(code) ? "rtl" : "ltr";
  return /[\u0590-\u08FF]/.test(text) ? "rtl" : "ltr";
}

export function pairKey(from, to) {
  return `${from}-${to}`;
}

export function isBundledPair(from, to) {
  return BUNDLED_PAIRS.includes(pairKey(from, to));
}

/**
 * Mozilla Release base-memory pairs available as downloadable offline
 * packs (snapshot of the registry, minus the bundled en<->ar pair).
 * The registry is re-read at download time, so a pair disappearing
 * upstream fails cleanly instead of installing something wrong.
 */
export const OFFLINE_PACK_PAIRS = [
  "af-en", "be-en", "bg-en", "ca-en", "cs-en", "de-en",
  "en-af", "en-az", "en-be", "en-bg", "en-bs", "en-ca", "en-cs",
  "en-de", "en-es", "en-et", "en-eu", "en-fi", "en-fr", "en-gl",
  "en-hr", "en-hu", "en-is", "en-it", "en-ja", "en-lt", "en-lv",
  "en-mr", "en-nl", "en-pl", "en-pt", "en-sk", "en-sl", "en-sr",
  "en-ta", "en-th", "en-tl", "en-ug", "en-uk", "en-ur", "en-vi",
  "en-zh", "en-zh_hant", "es-en", "et-en", "eu-en", "fi-en",
  "fr-en", "gl-en", "hu-en", "is-en", "it-en", "mr-en", "nl-en",
  "pl-en", "pt-en", "ru-en", "sl-en", "ta-en", "tl-en", "ug-en",
  "ur-en", "zh_hant-en",
].filter((pair) => {
  const [from, to] = pair.split(/-(?=[^-]+$)/);
  return LANGUAGE_BY_CODE.has(from) && LANGUAGE_BY_CODE.has(to);
});

/**
 * Can Bergamot translate from->to with the bundled models plus the
 * installed pack pairs? Direct model, or a pivot through English
 * (from->en and en->to), which is how the Mozilla models compose.
 */
export function canTranslateOffline(from, to, installedPairs = []) {
  if (!from || !to || from === to) return from === to && Boolean(from);
  const available = new Set([...BUNDLED_PAIRS, ...installedPairs]);
  if (available.has(pairKey(from, to))) return true;
  return available.has(pairKey(from, "en")) && available.has(pairKey("en", to));
}

/**
 * Offline status of one directed pair, for the language-picker labels
 * and the current-pair badge. Availability is pair-relative (a
 * language can be offline against English yet online-only against
 * another language), so the UI labels each option against the
 * language selected on the other side.
 *
 * Returns { status, label, missingPairs } where status is:
 *  - "offline": bundled/installed models (direct or English pivot)
 *    already cover the pair;
 *  - "download-pack": downloading missingPairs (a direct pack, or the
 *    missing pivot leg(s) through English) makes it work offline;
 *  - "online-only": Mozilla publishes no model that could cover it.
 */
export function pairAvailability(from, to, installedPairs = []) {
  if (from && from === to) {
    return { status: "offline", label: "Offline available", missingPairs: [] };
  }
  if (!from || !to || from === AUTO_DETECT || to === AUTO_DETECT) {
    return { status: "online-only", label: "Online only", missingPairs: [] };
  }
  if (canTranslateOffline(from, to, installedPairs)) {
    return { status: "offline", label: "Offline available", missingPairs: [] };
  }
  const available = new Set([...BUNDLED_PAIRS, ...installedPairs]);
  const downloadable = new Set(OFFLINE_PACK_PAIRS);
  const direct = pairKey(from, to);
  if (downloadable.has(direct)) {
    return { status: "download-pack", label: "Download pack for offline", missingPairs: [direct] };
  }
  // Pivot through English: every leg must already be available or be
  // a downloadable pack, with at least one leg still to download.
  const legs = [];
  if (from !== "en") legs.push(pairKey(from, "en"));
  if (to !== "en") legs.push(pairKey("en", to));
  const missingPairs = legs.filter((leg) => !available.has(leg));
  if (
    missingPairs.length > 0
    && missingPairs.every((leg) => downloadable.has(leg))
  ) {
    return { status: "download-pack", label: "Download pack for offline", missingPairs };
  }
  return { status: "online-only", label: "Online only", missingPairs: [] };
}

// ---------------------------------------------------------------------------
// Language detection
// ---------------------------------------------------------------------------

// Stopword scoring for Latin-script languages. Deliberately small:
// detection only needs to be right for study text, and the user can
// always pick the source language explicitly.
const STOPWORDS = {
  en: ["the", "and", "is", "to", "of", "in", "for", "with", "this", "that", "i", "you", "need", "study"],
  es: ["el", "la", "los", "las", "una", "es", "de", "en", "que", "para", "con", "por"],
  fr: ["le", "la", "les", "des", "une", "est", "de", "en", "que", "pour", "avec", "dans"],
  de: ["der", "die", "das", "und", "ist", "ein", "eine", "in", "zu", "mit", "für", "nicht"],
  it: ["il", "lo", "la", "gli", "una", "è", "di", "in", "che", "per", "con", "non"],
  pt: ["o", "a", "os", "as", "uma", "é", "de", "em", "que", "para", "com", "não"],
  nl: ["de", "het", "een", "en", "is", "van", "in", "te", "dat", "voor", "met"],
  tr: ["bir", "ve", "bu", "için", "ile", "de", "da", "ne", "çok", "olarak"],
  id: ["yang", "dan", "di", "ini", "untuk", "dengan", "tidak", "dari", "adalah"],
  vi: ["và", "của", "là", "trong", "cho", "với", "không", "một", "các"],
  pl: ["i", "w", "na", "nie", "to", "się", "z", "do", "jest", "dla"],
  cs: ["a", "v", "na", "se", "je", "to", "z", "do", "pro", "že"],
  sv: ["och", "det", "att", "i", "en", "jag", "för", "med", "inte"],
  da: ["og", "det", "at", "i", "en", "jeg", "for", "med", "ikke"],
  fi: ["ja", "on", "ei", "että", "se", "kun", "niin", "kuin", "mutta"],
  ro: ["și", "în", "la", "un", "o", "este", "pentru", "cu", "nu"],
  hu: ["a", "és", "az", "hogy", "nem", "van", "el", "meg", "is"],
  ca: ["el", "la", "els", "les", "una", "és", "de", "en", "que", "per", "amb"],
  af: ["die", "en", "van", "is", "ek", "nie", "in", "op", "met"],
  bs: ["i", "u", "je", "na", "se", "za", "od", "da", "ne"],
  hr: ["i", "u", "je", "na", "se", "za", "od", "da", "ne"],
  sk: ["a", "v", "na", "sa", "je", "to", "z", "do", "pre"],
  sl: ["in", "je", "na", "se", "za", "od", "da", "ne", "v"],
  et: ["ja", "on", "ei", "et", "see", "kui", "ka", "aga"],
  lv: ["un", "ir", "nav", "ka", "uz", "ar", "par", "no"],
  lt: ["ir", "yra", "ne", "kad", "į", "su", "iš", "tai"],
  gl: ["o", "a", "os", "as", "unha", "é", "de", "en", "que", "para", "con"],
  eu: ["eta", "da", "ez", "bat", "dira", "ere", "hau"],
  is: ["og", "er", "að", "í", "ekki", "það", "sem", "til"],
  ms: ["yang", "dan", "di", "ini", "untuk", "dengan", "tidak", "dari"],
};

/** Count letters per script so mixed text follows its majority script. */
function scriptCounts(text) {
  const counts = new Map();
  for (const char of text) {
    const code = char.codePointAt(0);
    let script = null;
    if ((code >= 0x0600 && code <= 0x06ff) || (code >= 0x0750 && code <= 0x077f)) script = "arabic";
    else if (code >= 0x0590 && code <= 0x05ff) script = "hebrew";
    else if (code >= 0x0400 && code <= 0x04ff) script = "cyrillic";
    else if (code >= 0x0370 && code <= 0x03ff) script = "greek";
    else if (code >= 0x3040 && code <= 0x30ff) script = "kana";
    else if (code >= 0xac00 && code <= 0xd7af) script = "hangul";
    else if (code >= 0x4e00 && code <= 0x9fff) script = "han";
    else if (code >= 0x0900 && code <= 0x097f) script = "devanagari";
    else if (code >= 0x0980 && code <= 0x09ff) script = "bengali";
    else if (code >= 0x0e00 && code <= 0x0e7f) script = "thai";
    else if (code >= 0x0b80 && code <= 0x0bff) script = "tamil";
    else if (/\p{L}/u.test(char)) script = "latin";
    if (script) counts.set(script, (counts.get(script) || 0) + 1);
  }
  return counts;
}

/**
 * Detect the language of `text`. Returns a language code, or null when
 * the text has no letters to judge by. Script first (Arabic, Cyrillic,
 * Han, ...), then stopword scoring for Latin-script languages.
 */
export function detectLanguage(text) {
  if (typeof text !== "string" || !/\p{L}/u.test(text)) return null;
  const counts = scriptCounts(text);
  let majority = null;
  let best = 0;
  for (const [script, count] of counts) {
    if (count > best) { best = count; majority = script; }
  }
  if (majority === "arabic") {
    if (/[\u0679\u0688\u0691\u06BA\u06D2]/.test(text)) return "ur";
    if (/[\u067E\u0686\u0698\u06AF\u06BE\u06CC]/.test(text)) return "fa";
    return "ar";
  }
  if (majority === "cyrillic") {
    if (/[іїєґІЇЄҐ]/.test(text)) return "uk";
    if (/[ўЎіІ]/.test(text)) return "be";
    if (/[ђћџЂЋЏ]/.test(text)) return "sr";
    if (/[ъЪ]/.test(text) && !/[ыэёЫЭЁ]/.test(text)) return "bg";
    return "ru";
  }
  const scriptCode = {
    hebrew: "he", greek: "el", kana: "ja", hangul: "ko", han: "zh",
    devanagari: "hi", bengali: "bn", thai: "th", tamil: "ta",
  }[majority];
  if (scriptCode) return scriptCode;

  const words = text.toLowerCase().match(/[\p{L}]+/gu) || [];
  if (!words.length) return null;
  const wordSet = new Set(words);
  let bestCode = "en";
  let bestScore = 0;
  for (const [code, stopwords] of Object.entries(STOPWORDS)) {
    let score = 0;
    for (const word of stopwords) if (wordSet.has(word)) score += 1;
    // Diacritics are a strong hint for a few languages.
    if (code === "de" && /[äöüß]/i.test(text)) score += 2;
    if (code === "es" && /[ñ¡¿]/i.test(text)) score += 2;
    if (code === "pt" && /[ãõ]/i.test(text)) score += 2;
    if (code === "tr" && /[ışğ]/i.test(text)) score += 2;
    if (code === "pl" && /[ąćęłńśźż]/i.test(text)) score += 2;
    if (code === "cs" && /[čďěňřšťůž]/i.test(text)) score += 2;
    if (score > bestScore) { bestScore = score; bestCode = code; }
  }
  return bestCode;
}

/**
 * Resolve the effective pair. With auto-detect, the source is the
 * detected language; if that equals the chosen target, the target
 * flips to the other bundled language (English <-> Arabic) so typing
 * English with target English still translates somewhere useful.
 * An explicit same-language pair is left alone (identity).
 */
export function resolvePair({ source, target, text }) {
  const detected = detectLanguage(text);
  if (source !== AUTO_DETECT) return { from: source, to: target, detected };
  const from = detected || (target === "ar" ? "en" : "ar");
  let to = target;
  if (from === to) to = from === "en" ? "ar" : "en";
  return { from, to, detected };
}

// ---------------------------------------------------------------------------
// MyMemory online translation
// ---------------------------------------------------------------------------

const utf8Length = (text) => new TextEncoder().encode(text).length;

/** Split one over-long piece on word boundaries, then by code point. */
function splitLongPiece(piece, maxBytes, out) {
  let current = "";
  const push = () => { if (current) { out.push(current); current = ""; } };
  for (const token of piece.split(/(\s+)/)) {
    if (!token) continue;
    if (utf8Length(token) > maxBytes) {
      push();
      let chunk = "";
      for (const char of token) {
        if (utf8Length(chunk + char) > maxBytes) { out.push(chunk); chunk = char; }
        else chunk += char;
      }
      current = chunk;
    } else if (utf8Length(current + token) > maxBytes) {
      push();
      current = token.trimStart() === token ? token : token.trimStart();
      if (!current.trim()) current = "";
    } else {
      current += token;
    }
  }
  push();
}

/**
 * Split text into chunks of at most `maxBytes` UTF-8 bytes, preferring
 * sentence boundaries so each MyMemory request keeps its context.
 * Joining the translated chunks with "" (online) preserves spacing
 * because chunks keep their trailing whitespace where possible.
 */
export function chunkText(text, maxBytes = MYMEMORY_MAX_BYTES) {
  const source = String(text ?? "");
  if (!source.trim()) return [];
  if (utf8Length(source) <= maxBytes) return [source];
  const sentences = source.match(/[^.!?؟\n]+[.!?؟]*\s*|\n+/g) || [source];
  const chunks = [];
  let current = "";
  for (const sentence of sentences) {
    if (utf8Length(sentence) > maxBytes) {
      if (current.trim()) chunks.push(current);
      current = "";
      splitLongPiece(sentence, maxBytes, chunks);
    } else if (utf8Length(current + sentence) > maxBytes) {
      if (current.trim()) chunks.push(current);
      current = sentence;
    } else {
      current += sentence;
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.filter((chunk) => chunk.trim());
}

export function onlineCode(code) {
  return languageByCode(code)?.onlineCode || code;
}

export function myMemoryUrl(text, from, to) {
  const params = new URLSearchParams({
    q: text,
    langpair: `${onlineCode(from)}|${onlineCode(to)}`,
  });
  return `https://api.mymemory.translated.net/get?${params.toString()}`;
}

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&");
}

/**
 * Validate a MyMemory response body and return the translated text.
 * Throws an Error with `code` "quota" when the anonymous daily quota
 * is exhausted, "online" for any other failure — callers fall back to
 * offline translation either way.
 */
export function parseMyMemoryResponse(body) {
  const fail = (code, message) => {
    const error = new Error(message);
    error.code = code;
    throw error;
  };
  if (!body || typeof body !== "object") fail("online", "Empty translation response.");
  if (body.quotaFinished === true) fail("quota", "Online translation quota finished.");
  const status = Number(body.responseStatus);
  if (status !== 200) {
    if (status === 429 || status === 403) fail("quota", "Online translation quota finished.");
    fail("online", `Online translation failed (${body.responseStatus ?? "unknown"}).`);
  }
  const translated = body.responseData?.translatedText;
  if (typeof translated !== "string" || !translated.trim()) {
    fail("online", "Online translation returned no text.");
  }
  if (/MYMEMORY WARNING|QUOTA|INVALID (EMAIL|SOURCE|TARGET)/i.test(translated)) {
    fail("quota", "Online translation quota finished.");
  }
  return decodeEntities(translated);
}

/** Milliseconds left until `deadlineAt` (epoch ms), never negative. */
export function remainingMs(deadlineAt, now = Date.now()) {
  if (!Number.isFinite(deadlineAt)) return 0;
  return Math.max(0, deadlineAt - now);
}

/**
 * Map `items` through async `worker(item, index, signal)` with at
 * most `limit` workers in flight, preserving input order in the
 * result regardless of completion order.
 *
 * The signal handed to workers aborts when the caller's signal
 * aborts or when any worker fails, so in-flight requests can be
 * cancelled instead of running to their own timeouts; no new items
 * are started after a failure. `onProgress(completed, total)` fires
 * after each success (a throwing callback never fails the work).
 */
export async function mapWithConcurrency(items, limit, worker, { signal, onProgress } = {}) {
  const list = Array.from(items ?? []);
  const results = new Array(list.length);
  if (!list.length) return results;
  const width = Math.max(1, Math.min(Math.floor(limit) || 1, list.length));
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  let nextIndex = 0;
  let completed = 0;
  let firstError = null;
  const run = async () => {
    while (!firstError && !controller.signal.aborted) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= list.length) return;
      try {
        results[index] = await worker(list[index], index, controller.signal);
      } catch (error) {
        if (!firstError) {
          firstError = error;
          controller.abort();
        }
        return;
      }
      completed += 1;
      try { onProgress?.(completed, list.length); } catch { /* Progress is advisory. */ }
    }
  };
  try {
    await Promise.all(Array.from({ length: width }, run));
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }
  if (firstError) throw firstError;
  if (controller.signal.aborted) {
    const error = new Error("Translation cancelled.");
    error.name = "AbortError";
    throw error;
  }
  return results;
}

// ---------------------------------------------------------------------------
// Dictionary (single English word, dictionaryapi.dev)
// ---------------------------------------------------------------------------

export function isSingleEnglishWord(text) {
  return typeof text === "string" && /^[A-Za-z][A-Za-z'-]*$/.test(text.trim());
}

export function dictionaryUrl(word) {
  return `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.trim().toLowerCase())}`;
}

/** Normalize a dictionaryapi.dev payload; null when it has no entry. */
export function parseDictionaryResponse(body) {
  const entry = Array.isArray(body) ? body[0] : null;
  if (!entry || typeof entry.word !== "string") return null;
  const phonetics = Array.isArray(entry.phonetics) ? entry.phonetics : [];
  const phonetic = entry.phonetic
    || phonetics.find((item) => item?.text)?.text
    || "";
  const audio = phonetics.find((item) => item?.audio)?.audio || "";
  const meanings = (Array.isArray(entry.meanings) ? entry.meanings : [])
    .slice(0, 4)
    .map((meaning) => ({
      partOfSpeech: String(meaning?.partOfSpeech || ""),
      definitions: (Array.isArray(meaning?.definitions) ? meaning.definitions : [])
        .slice(0, 3)
        .map((definition) => ({
          definition: String(definition?.definition || ""),
          example: String(definition?.example || ""),
          synonyms: (Array.isArray(definition?.synonyms) ? definition.synonyms : [])
            .slice(0, 6).map(String),
        }))
        .filter((definition) => definition.definition),
    }))
    .filter((meaning) => meaning.definitions.length);
  if (!meanings.length) return null;
  return { word: entry.word, phonetic, audio, meanings };
}

// ---------------------------------------------------------------------------
// LRU translation cache (injected storage, localStorage-shaped)
// ---------------------------------------------------------------------------

export function cacheKey(from, to, text) {
  return `${from}|${to}|${String(text).trim()}`;
}

/**
 * Small LRU cache persisted through injected storage as a JSON array
 * of [key, value] pairs, most-recent last. Corrupt or unavailable
 * storage degrades to a memory-only cache.
 */
export function createLruCache({ maxEntries = 200, storage = null, storageKey = "studyflow-translator-cache" } = {}) {
  const map = new Map();
  try {
    const raw = storage?.getItem(storageKey);
    const entries = raw ? JSON.parse(raw) : [];
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string") {
          map.set(entry[0], entry[1]);
        }
      }
    }
  } catch { /* Memory-only cache. */ }
  while (map.size > maxEntries) map.delete(map.keys().next().value);

  const persist = () => {
    try { storage?.setItem(storageKey, JSON.stringify([...map.entries()])); } catch { /* Full/blocked storage: keep memory copy. */ }
  };

  return {
    get(key) {
      if (!map.has(key)) return null;
      const value = map.get(key);
      map.delete(key);
      map.set(key, value); // Touch: now most-recently used.
      persist();
      return value;
    },
    set(key, value) {
      if (map.has(key)) map.delete(key);
      map.set(key, value);
      while (map.size > maxEntries) map.delete(map.keys().next().value);
      persist();
    },
    get size() { return map.size; },
  };
}

// ---------------------------------------------------------------------------
// History / favorites / saved words
// ---------------------------------------------------------------------------

function normalizeEntry(entry) {
  if (!entry || typeof entry !== "object") return null;
  const { from, to, source, target } = entry;
  if (typeof from !== "string" || typeof to !== "string") return null;
  if (typeof source !== "string" || !source.trim()) return null;
  if (typeof target !== "string" || !target.trim()) return null;
  return {
    id: typeof entry.id === "string" && entry.id ? entry.id : `${from}|${to}|${source.trim()}`,
    from, to,
    source: source.trim(),
    target: target.trim(),
    at: Number.isFinite(entry.at) ? entry.at : 0,
  };
}

/** Parse a stored JSON list, dropping anything malformed. */
export function parseStoredEntries(raw, max = 100) {
  try {
    const list = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!Array.isArray(list)) return [];
    return list.map(normalizeEntry).filter(Boolean).slice(0, max);
  } catch {
    return [];
  }
}

/** Prepend an entry, de-duplicating the same pair+source, capped. */
export function addEntry(list, entry, max = 50) {
  const normalized = normalizeEntry(entry);
  if (!normalized) return [...list];
  const rest = list.filter(
    (item) => !(item.from === normalized.from && item.to === normalized.to && item.source === normalized.source),
  );
  return [normalized, ...rest].slice(0, max);
}

export function hasEntry(list, entry) {
  const normalized = normalizeEntry(entry);
  if (!normalized) return false;
  return list.some(
    (item) => item.from === normalized.from && item.to === normalized.to && item.source === normalized.source,
  );
}

/** Toggle an entry in a favorites/saved list; returns the new list. */
export function toggleEntry(list, entry, max = 200) {
  return hasEntry(list, entry)
    ? list.filter((item) => !(item.from === entry.from && item.to === entry.to && item.source === String(entry.source).trim()))
    : addEntry(list, entry, max);
}

// ---------------------------------------------------------------------------
// Mozilla registry / offline packs
// ---------------------------------------------------------------------------

const PACK_FILE_PARTS = ["model", "lexicalShortlist", "vocab", "srcVocab", "trgVocab"];

/**
 * Offline-pack download caps. Real base-memory packs are ~25 MB gzipped
 * total; anything far beyond these bounds is not a Mozilla pack and must
 * be refused instead of filling memory/IndexedDB.
 */
export const PACK_LIMITS = {
  maxFileBytes: 64 * 1024 * 1024,
  maxTotalBytes: 96 * 1024 * 1024,
  maxUncompressedFileBytes: 128 * 1024 * 1024,
  registryTimeoutMs: 30_000,
  fileTimeoutMs: 5 * 60_000,
};

export function assertPackSize(bytes, limit, label) {
  if (!Number.isFinite(bytes) || bytes < 0 || bytes > limit) {
    throw new Error(`Offline pack ${label} is larger than expected; download discarded.`);
  }
}

/**
 * Return the WebCrypto SubtleCrypto interface, or throw. Pack hash
 * verification is fail-closed: a WebView without WebCrypto (or
 * without SHA-256 digest) must refuse the pack, never install or
 * load it unverified. Takes the crypto object explicitly so the
 * missing-WebCrypto path is unit-testable.
 */
export function requireSubtleCrypto(cryptoLike) {
  const subtle = cryptoLike?.subtle;
  if (!subtle || typeof subtle.digest !== "function") {
    throw new Error(
      "This WebView cannot verify offline pack downloads (no SHA-256), so the pack was not installed.",
    );
  }
  return subtle;
}

/**
 * Parts of a previously installed pack that a replacement pack no
 * longer contains (e.g. a split src/trg vocab replaced by a shared
 * vocab). The installer deletes these in the same IndexedDB
 * transaction that writes the new pack, so a reinstall never leaves
 * stale model files behind.
 */
export function stalePackParts(oldFiles, newFiles) {
  const keep = new Set((newFiles ?? []).map((file) => file?.part).filter(Boolean));
  return (oldFiles ?? [])
    .map((file) => file?.part)
    .filter((part) => part && !keep.has(part));
}

/**
 * Pick the model to download for a pair from the Mozilla registry:
 * Release base-memory first (same architecture as the bundled pair),
 * then any Release model. Returns { from, to, architecture, files }
 * with files normalized to [{ part, path, uncompressedHash,
 * uncompressedSize }], or null when the pair has no Release model.
 */
export function selectRegistryModel(registry, from, to) {
  const models = registry?.models?.[pairKey(from, to)];
  if (!Array.isArray(models)) return null;
  const release = models.filter((model) => model?.releaseStatus === "Release");
  const chosen = release.find((model) => model.architecture === "base-memory") || release[0];
  if (!chosen?.files) return null;
  const files = [];
  for (const part of PACK_FILE_PARTS) {
    const file = chosen.files[part];
    if (file?.path) {
      files.push({
        part,
        path: file.path,
        uncompressedHash: file.uncompressedHash || null,
        uncompressedSize: file.uncompressedSize || null,
      });
    }
  }
  const parts = new Set(files.map((file) => file.part));
  const hasVocab = parts.has("vocab") || (parts.has("srcVocab") && parts.has("trgVocab"));
  if (!parts.has("model") || !parts.has("lexicalShortlist") || !hasVocab) return null;
  return { from, to, architecture: chosen.architecture || "", files };
}

/** Registry baseUrl needs a trailing slash before joining file paths. */
export function registryFileUrl(registry, path) {
  const base = String(registry?.baseUrl || "");
  return `${base.endsWith("/") ? base : `${base}/`}${path}`;
}

// ---------------------------------------------------------------------------
// Text-to-speech voice picking
// ---------------------------------------------------------------------------

export function ttsTag(code) {
  return languageByCode(code)?.tts || code;
}

/**
 * Pick the best installed voice for a language: exact BCP-47 match,
 * then same primary language, else null (caller shows guidance to
 * install a voice for that language in Windows settings).
 */
export function pickVoice(voices, code) {
  if (!Array.isArray(voices) || !voices.length) return null;
  const tag = ttsTag(code).toLowerCase();
  const primary = tag.split("-")[0];
  return voices.find((voice) => voice?.lang?.toLowerCase() === tag)
    || voices.find((voice) => voice?.lang?.toLowerCase().split("-")[0] === primary)
    || null;
}

/**
 * Can this device actually speak `code` right now? Distinguishes the
 * failure modes the UI must explain differently: no speechSynthesis
 * at all, speechSynthesis reporting no voices yet (they load
 * asynchronously in some WebViews), and voices installed but none
 * for this language. `message` is ready to show; empty when a voice
 * is available.
 */
export function ttsAvailability(voices, code, supported = true) {
  const name = languageName(code);
  const tag = ttsTag(code);
  if (!supported) {
    return {
      status: "unsupported",
      voice: null,
      message:
        "Text-to-speech is not available in this WebView, so listening is unavailable here. " +
        "You can still copy the text into another app to hear it read aloud.",
    };
  }
  if (!Array.isArray(voices) || !voices.length) {
    return {
      status: "no-voices",
      voice: null,
      message:
        `No text-to-speech voices are reported yet, so ${name} cannot be spoken. ` +
        "Wait a moment and try again; if it stays empty, install or enable a voice in " +
        "Windows Settings → Time & language → Speech → Manage voices, or on Android in " +
        "Settings → Accessibility → Text-to-speech output.",
    };
  }
  const voice = pickVoice(voices, code);
  if (!voice) {
    return {
      status: "no-voice",
      voice: null,
      message:
        `No ${name} (${tag}) voice is installed, so this text cannot be spoken yet. ` +
        `Add a ${name} voice in Windows Settings → Time & language → Speech → Manage voices, ` +
        "or on Android in Settings → Accessibility → Text-to-speech output, then try again.",
    };
  }
  return { status: "available", voice, message: "" };
}
