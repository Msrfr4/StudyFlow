import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AUTO_DETECT, LANGUAGES, OFFLINE_PACK_PAIRS, ONLINE_CHUNK_CONCURRENCY,
  ONLINE_CHUNK_TIMEOUT_MS, TRANSLATION_DEADLINE_MS, addEntry, cacheKey,
  canTranslateOffline, chunkText, createLruCache, detectLanguage,
  dictionaryUrl, directionFor, hasEntry, isBundledPair,
  isSingleEnglishWord, languageName, mapWithConcurrency, myMemoryUrl,
  pairAvailability, parseDictionaryResponse, parseMyMemoryResponse,
  parseStoredEntries, pickVoice, registryFileUrl, remainingMs,
  requireSubtleCrypto, resolvePair, selectRegistryModel, stalePackParts,
  toggleEntry, ttsAvailability,
} from "../src/engine/translator.js";

const bytes = (text) => new TextEncoder().encode(text).length;

test("languages: English and Arabic first, unique codes, RTL flags", () => {
  assert.equal(LANGUAGES[0].code, "en");
  assert.equal(LANGUAGES[1].code, "ar");
  assert.ok(LANGUAGES.length >= 30);
  assert.equal(new Set(LANGUAGES.map((l) => l.code)).size, LANGUAGES.length);
  assert.equal(directionFor("ar"), "rtl");
  assert.equal(directionFor("en"), "ltr");
  assert.equal(directionFor(AUTO_DETECT, "مرحبا"), "rtl");
  assert.equal(languageName(AUTO_DETECT), "Detect language");
});

test("bundled pair is en<->ar; offline pivot goes through English", () => {
  assert.ok(isBundledPair("en", "ar"));
  assert.ok(isBundledPair("ar", "en"));
  assert.ok(!isBundledPair("en", "de"));
  assert.ok(canTranslateOffline("en", "ar"));
  assert.ok(!canTranslateOffline("ar", "de"));
  assert.ok(canTranslateOffline("ar", "de", ["en-de"]));
  assert.ok(canTranslateOffline("de", "ar", ["de-en"]));
  assert.ok(!canTranslateOffline("de", "fr", ["de-en"]));
  assert.ok(canTranslateOffline("de", "fr", ["de-en", "en-fr"]));
  assert.ok(OFFLINE_PACK_PAIRS.includes("en-de"));
  assert.ok(!OFFLINE_PACK_PAIRS.includes("en-ar"));
});

test("detectLanguage: scripts", () => {
  assert.equal(detectLanguage("أحتاج للدراسة لامتحاناتي النهائية غداً"), "ar");
  assert.equal(detectLanguage("אני צריך ללמוד למבחן"), "he");
  assert.equal(detectLanguage("Мне нужно учиться к экзамену"), "ru");
  assert.equal(detectLanguage("Мені потрібно вчитися до іспиту"), "uk");
  assert.equal(detectLanguage("我需要为考试学习"), "zh");
  assert.equal(detectLanguage("試験のために勉強する必要があります"), "ja");
  assert.equal(detectLanguage("시험을 위해 공부해야 합니다"), "ko");
  assert.equal(detectLanguage("Πρέπει να μελετήσω για τις εξετάσεις"), "el");
  assert.equal(detectLanguage("मुझे परीक्षा के लिए पढ़ना है"), "hi");
  assert.equal(detectLanguage("12345 !!!"), null);
  assert.equal(detectLanguage(""), null);
});

test("detectLanguage: Latin stopwords", () => {
  assert.equal(detectLanguage("I need to study robot lectures before the final exam"), "en");
  assert.equal(detectLanguage("Necesito estudiar para el examen de mañana con mis apuntes"), "es");
  assert.equal(detectLanguage("Je dois étudier pour l'examen avec mes notes"), "fr");
  assert.equal(detectLanguage("Ich muss für die Prüfung lernen und das ist wichtig"), "de");
});

test("resolvePair: auto-detect, target flip, explicit pair untouched", () => {
  assert.deepEqual(
    resolvePair({ source: AUTO_DETECT, target: "ar", text: "Hello world, this is a test" }),
    { from: "en", to: "ar", detected: "en" },
  );
  // Typing English with target English flips the target to Arabic.
  assert.deepEqual(
    resolvePair({ source: AUTO_DETECT, target: "en", text: "Hello world, this is a test" }),
    { from: "en", to: "ar", detected: "en" },
  );
  assert.deepEqual(
    resolvePair({ source: AUTO_DETECT, target: "ar", text: "أحتاج للدراسة غداً" }),
    { from: "ar", to: "en", detected: "ar" },
  );
  const explicit = resolvePair({ source: "en", target: "en", text: "Hello" });
  assert.equal(explicit.from, "en");
  assert.equal(explicit.to, "en");
});

test("chunkText: short text stays whole, empty text yields nothing", () => {
  assert.deepEqual(chunkText("Hello world."), ["Hello world."]);
  assert.deepEqual(chunkText("   "), []);
  assert.deepEqual(chunkText(""), []);
});

test("chunkText: sentence packing respects the 500-byte cap", () => {
  const text = "The mitochondria is the powerhouse of the cell. ".repeat(40);
  const chunks = chunkText(text);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) assert.ok(bytes(chunk) <= 500, `${bytes(chunk)} bytes`);
  assert.equal(chunks.join("").replace(/\s+/g, " ").trim(), text.replace(/\s+/g, " ").trim());
});

test("chunkText: Arabic (2-byte chars) and one giant word", () => {
  const arabic = "أحتاج للدراسة لامتحاناتي النهائية غداً. ".repeat(30);
  for (const chunk of chunkText(arabic)) assert.ok(bytes(chunk) <= 500);
  const giant = "a".repeat(1500);
  const chunks = chunkText(giant);
  assert.equal(chunks.join(""), giant);
  for (const chunk of chunks) assert.ok(bytes(chunk) <= 500);
  const longSentence = `${"word ".repeat(300)}end.`;
  for (const chunk of chunkText(longSentence)) assert.ok(bytes(chunk) <= 500);
});

test("myMemoryUrl: langpair with online code mapping", () => {
  const url = new URL(myMemoryUrl("hello world", "en", "ar"));
  assert.equal(url.origin + url.pathname, "https://api.mymemory.translated.net/get");
  assert.equal(url.searchParams.get("q"), "hello world");
  assert.equal(url.searchParams.get("langpair"), "en|ar");
  assert.equal(new URL(myMemoryUrl("hi", "en", "zh")).searchParams.get("langpair"), "en|zh-CN");
});

test("parseMyMemoryResponse: ok, entities, quota, errors", () => {
  assert.equal(
    parseMyMemoryResponse({ responseStatus: 200, responseData: { translatedText: "مرحبا &quot;بالعالم&quot;" } }),
    'مرحبا "بالعالم"',
  );
  assert.equal(
    parseMyMemoryResponse({ responseStatus: "200", responseData: { translatedText: "Hola" } }),
    "Hola",
  );
  assert.throws(
    () => parseMyMemoryResponse({ responseStatus: 200, quotaFinished: true, responseData: { translatedText: "x" } }),
    (error) => error.code === "quota",
  );
  assert.throws(
    () => parseMyMemoryResponse({ responseStatus: 403, responseData: { translatedText: "MYMEMORY WARNING: QUOTA" } }),
    (error) => error.code === "quota",
  );
  assert.throws(
    () => parseMyMemoryResponse({ responseStatus: 500, responseData: {} }),
    (error) => error.code === "online",
  );
  assert.throws(() => parseMyMemoryResponse(null), (error) => error.code === "online");
  assert.throws(
    () => parseMyMemoryResponse({ responseStatus: 200, responseData: { translatedText: "  " } }),
    (error) => error.code === "online",
  );
});

test("dictionary: single-word gate, URL, payload normalization", () => {
  assert.ok(isSingleEnglishWord("mitochondria"));
  assert.ok(isSingleEnglishWord("  well-known "));
  assert.ok(!isSingleEnglishWord("two words"));
  assert.ok(!isSingleEnglishWord("مرحبا"));
  assert.ok(!isSingleEnglishWord(""));
  assert.equal(dictionaryUrl("Cell"), "https://api.dictionaryapi.dev/api/v2/entries/en/cell");
  const entry = parseDictionaryResponse([{
    word: "cell",
    phonetic: "/sɛl/",
    phonetics: [{ text: "/sɛl/", audio: "https://example.test/cell.mp3" }],
    meanings: [{
      partOfSpeech: "noun",
      definitions: [{ definition: "The smallest unit of life.", example: "A blood cell.", synonyms: ["unit"] }],
    }],
  }]);
  assert.equal(entry.word, "cell");
  assert.equal(entry.phonetic, "/sɛl/");
  assert.equal(entry.meanings[0].definitions[0].example, "A blood cell.");
  assert.equal(parseDictionaryResponse({ title: "No Definitions Found" }), null);
  assert.equal(parseDictionaryResponse([]), null);
});

test("LRU cache: eviction, touch order, persistence, corrupt storage", () => {
  const store = new Map();
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  const cache = createLruCache({ maxEntries: 3, storage });
  cache.set(cacheKey("en", "ar", "one"), "١");
  cache.set("b", "2");
  cache.set("c", "3");
  assert.equal(cache.get(cacheKey("en", "ar", "one")), "١"); // touch
  cache.set("d", "4"); // evicts b (least recently used)
  assert.equal(cache.get("b"), null);
  assert.equal(cache.size, 3);

  const reloaded = createLruCache({ maxEntries: 3, storage });
  assert.equal(reloaded.get("d"), "4");

  const corrupt = createLruCache({ storage: { getItem: () => "{nope", setItem: () => { throw new Error("full"); } } });
  corrupt.set("x", "y");
  assert.equal(corrupt.get("x"), "y");
});

test("history/favorites entries: add, dedupe, toggle, parse", () => {
  const entry = { from: "en", to: "ar", source: "cell", target: "خلية", at: 1 };
  let list = addEntry([], entry);
  list = addEntry(list, { from: "ar", to: "en", source: "خلية", target: "cell", at: 2 });
  list = addEntry(list, { ...entry, target: "الخلية", at: 3 });
  assert.equal(list.length, 2);
  assert.equal(list[0].target, "الخلية");
  assert.ok(hasEntry(list, entry));
  list = toggleEntry(list, entry);
  assert.ok(!hasEntry(list, entry));
  list = toggleEntry(list, entry);
  assert.ok(hasEntry(list, entry));

  assert.deepEqual(parseStoredEntries("not json"), []);
  assert.deepEqual(parseStoredEntries([{ from: "en" }, null, entry]).length, 1);
  assert.equal(addEntry([], { from: "en", to: "ar", source: " ", target: "x" }).length, 0);
});

const REGISTRY = {
  baseUrl: "https://storage.googleapis.com/example-data",
  models: {
    "en-de": [
      {
        architecture: "base", releaseStatus: null,
        files: {
          model: { path: "models/en-de/base/model.gz" },
          lexicalShortlist: { path: "models/en-de/base/lex.gz" },
          vocab: { path: "models/en-de/base/vocab.gz" },
        },
      },
      {
        architecture: "base-memory", releaseStatus: "Release",
        files: {
          model: { path: "models/en-de/rel/model.gz", uncompressedHash: "abc123", uncompressedSize: 31561787 },
          lexicalShortlist: { path: "models/en-de/rel/lex.gz" },
          srcVocab: { path: "models/en-de/rel/src.spm.gz" },
          trgVocab: { path: "models/en-de/rel/trg.spm.gz" },
        },
      },
    ],
    "en-xx": [{ architecture: "base-memory", releaseStatus: null, files: {} }],
  },
};

test("selectRegistryModel: Release base-memory, split vocab, missing pair", () => {
  const model = selectRegistryModel(REGISTRY, "en", "de");
  assert.equal(model.architecture, "base-memory");
  assert.deepEqual(model.files.map((f) => f.part), ["model", "lexicalShortlist", "srcVocab", "trgVocab"]);
  assert.equal(model.files[0].uncompressedHash, "abc123");
  assert.equal(selectRegistryModel(REGISTRY, "en", "xx"), null);
  assert.equal(selectRegistryModel(REGISTRY, "de", "en"), null);
  assert.equal(selectRegistryModel(null, "en", "de"), null);
});

test("registryFileUrl: baseUrl trailing slash", () => {
  assert.equal(
    registryFileUrl(REGISTRY, "models/en-de/rel/model.gz"),
    "https://storage.googleapis.com/example-data/models/en-de/rel/model.gz",
  );
  assert.equal(
    registryFileUrl({ baseUrl: "https://x.test/" }, "a.gz"),
    "https://x.test/a.gz",
  );
});

test("pickVoice: exact tag, primary language, none installed", () => {
  const voices = [
    { lang: "en-GB", name: "British" },
    { lang: "ar-EG", name: "Egyptian Arabic" },
    { lang: "de-DE", name: "German" },
  ];
  assert.equal(pickVoice(voices, "de").name, "German");
  assert.equal(pickVoice(voices, "ar").name, "Egyptian Arabic");
  assert.equal(pickVoice(voices, "en").name, "British");
  assert.equal(pickVoice(voices, "fr"), null);
  assert.equal(pickVoice([], "en"), null);
});

test("pairAvailability: offline / download pack / online only labels", () => {
  // Bundled pair and identity need no download.
  assert.deepEqual(pairAvailability("en", "ar"), {
    status: "offline", label: "Offline available", missingPairs: [],
  });
  assert.equal(pairAvailability("de", "de").status, "offline");
  // Direct downloadable pack.
  assert.deepEqual(pairAvailability("en", "de"), {
    status: "download-pack", label: "Download pack for offline", missingPairs: ["en-de"],
  });
  // Pivot: ar->de has no direct pack, but ar->en is bundled and the
  // en->de leg is downloadable.
  assert.deepEqual(pairAvailability("ar", "de").missingPairs, ["en-de"]);
  assert.deepEqual(pairAvailability("de", "ar").missingPairs, ["de-en"]);
  // Both pivot legs missing.
  assert.deepEqual(pairAvailability("de", "fr").missingPairs, ["de-en", "en-fr"]);
  // One leg installed narrows the download to the other.
  assert.deepEqual(pairAvailability("de", "fr", ["de-en"]).missingPairs, ["en-fr"]);
  assert.equal(pairAvailability("de", "fr", ["de-en", "en-fr"]).status, "offline");
  assert.equal(pairAvailability("en", "de", ["en-de"]).status, "offline");
  // No Mozilla model can cover these, even via English.
  assert.deepEqual(pairAvailability("en", "he"), {
    status: "online-only", label: "Online only", missingPairs: [],
  });
  assert.equal(pairAvailability("he", "ar").status, "online-only");
  assert.equal(pairAvailability("en", "ru").status, "online-only");
  assert.equal(pairAvailability(AUTO_DETECT, "ar").status, "online-only");
});

test("mapWithConcurrency: limit respected, order preserved, progress reported", async () => {
  assert.equal(ONLINE_CHUNK_CONCURRENCY, 3);
  assert.ok(TRANSLATION_DEADLINE_MS > ONLINE_CHUNK_TIMEOUT_MS);
  const items = [30, 5, 20, 1, 10, 1, 15];
  let inFlight = 0;
  let maxInFlight = 0;
  const progress = [];
  const results = await mapWithConcurrency(items, 3, async (ms, index) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, ms));
    inFlight -= 1;
    return `${index}:${ms}`;
  }, { onProgress: (completed, total) => progress.push([completed, total]) });
  assert.equal(maxInFlight, 3);
  assert.deepEqual(results, items.map((ms, index) => `${index}:${ms}`));
  assert.deepEqual(progress.map(([completed]) => completed), [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(progress.every(([, total]) => total === items.length));
  assert.deepEqual(await mapWithConcurrency([], 3, async () => 1), []);
});

test("mapWithConcurrency: failure aborts siblings and starts nothing new", async () => {
  const started = [];
  let siblingAborted = false;
  await assert.rejects(
    mapWithConcurrency([0, 1, 2, 3, 4], 2, async (_item, index, signal) => {
      started.push(index);
      if (index === 0) throw Object.assign(new Error("quota"), { code: "quota" });
      await new Promise((resolve) => {
        signal.addEventListener("abort", () => { siblingAborted = true; resolve(); }, { once: true });
        setTimeout(resolve, 200);
      });
      return index;
    }),
    (error) => error.code === "quota",
  );
  assert.deepEqual(started, [0, 1]);
  assert.ok(siblingAborted);
});

test("mapWithConcurrency: caller abort rejects as AbortError", async () => {
  const controller = new AbortController();
  const promise = mapWithConcurrency([1, 2], 2, async (_item, _index, signal) => {
    await new Promise((resolve) => {
      signal.addEventListener("abort", resolve, { once: true });
      setTimeout(resolve, 200);
    });
    return 1;
  }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(promise, (error) => error.name === "AbortError");
});

test("remainingMs: deadline arithmetic clamps at zero", () => {
  assert.equal(remainingMs(10_000, 4_000), 6_000);
  assert.equal(remainingMs(10_000, 10_000), 0);
  assert.equal(remainingMs(10_000, 99_000), 0);
  assert.equal(remainingMs(Number.NaN, 0), 0);
});

test("requireSubtleCrypto: fail-closed without WebCrypto", () => {
  for (const missing of [undefined, null, {}, { subtle: null }, { subtle: {} }]) {
    assert.throws(() => requireSubtleCrypto(missing), /no SHA-256/);
  }
  const subtle = { digest: async () => new ArrayBuffer(0) };
  assert.equal(requireSubtleCrypto({ subtle }), subtle);
});

test("stalePackParts: replacement pack drops only removed parts", () => {
  const oldFiles = [{ part: "model" }, { part: "lexicalShortlist" }, { part: "srcVocab" }, { part: "trgVocab" }];
  const newFiles = [{ part: "model" }, { part: "lexicalShortlist" }, { part: "vocab" }];
  assert.deepEqual(stalePackParts(oldFiles, newFiles), ["srcVocab", "trgVocab"]);
  assert.deepEqual(stalePackParts(newFiles, newFiles), []);
  assert.deepEqual(stalePackParts(null, newFiles), []);
  assert.deepEqual(stalePackParts(oldFiles, null), ["model", "lexicalShortlist", "srcVocab", "trgVocab"]);
});

test("ttsAvailability: available, missing voice, no voices, unsupported", () => {
  const voices = [{ lang: "en-GB", name: "British" }, { lang: "ar-EG", name: "Egyptian" }];
  const ok = ttsAvailability(voices, "ar");
  assert.equal(ok.status, "available");
  assert.equal(ok.voice.name, "Egyptian");
  assert.equal(ok.message, "");

  const missing = ttsAvailability(voices, "de");
  assert.equal(missing.status, "no-voice");
  assert.match(missing.message, /No German \(de-DE\) voice is installed/);
  assert.match(missing.message, /Manage voices/);
  assert.match(missing.message, /Text-to-speech output/);

  const none = ttsAvailability([], "en");
  assert.equal(none.status, "no-voices");
  assert.match(none.message, /No text-to-speech voices are reported yet/);

  const unsupported = ttsAvailability(voices, "en", false);
  assert.equal(unsupported.status, "unsupported");
  assert.match(unsupported.message, /not available in this WebView/);
});

test("translator wiring: deadline, concurrency, progress, labels, atomic pack, TTS", () => {
  const lib = readFileSync(new URL("../src/lib/translator.ts", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../src/features/Translator.tsx", import.meta.url), "utf8");
  // Online-first order is preserved (Mohamed's decision): the online
  // attempt still runs before the offline fallback in translateText.
  assert.ok(lib.indexOf("translateOnline(trimmed") < lib.indexOf("translateOffline(trimmed"));
  assert.match(lib, /TRANSLATION_DEADLINE_MS/);
  assert.match(lib, /mapWithConcurrency\(\s*chunks,\s*ONLINE_CHUNK_CONCURRENCY/);
  assert.match(lib, /onProgress/);
  // Hash verification fails closed, checked before any download/write.
  assert.match(lib, /requireSubtleCrypto\(globalThis\.crypto\)/);
  assert.ok(
    lib.indexOf("requireSubtleCrypto(globalThis.crypto)") < lib.indexOf("fetchWithTimeout(REGISTRY_URL"),
    "WebCrypto check must precede pack download",
  );
  // Atomic install: old pack read and stale parts deleted inside the
  // same transaction that writes the new files and pack record.
  assert.match(lib, /stalePackParts\(old\?\.files, files\)/);
  assert.ok(lib.indexOf("stalePackParts(old?.files") < lib.indexOf("packStore.put(pack)"));
  // UI: pair labels, progress indicator, TTS availability message.
  assert.match(ui, /pairAvailability\(code, state\.target/);
  assert.match(ui, /availability\.label/);
  assert.match(ui, /role="progressbar"/);
  assert.match(ui, /progressText\(state\.progress\)/);
  assert.match(ui, /ttsAvailability\(/);
  assert.match(ui, /targetVoice\.message/);
});

test("pack download timeout covers streamed body, not just headers", () => {
  const lib = readFileSync(new URL("../src/lib/translator.ts", import.meta.url), "utf8");
  // Deadline spans fetch + reader.read loop; abort + reader cancel.
  assert.match(lib, /async function downloadPackFile/);
  const body = lib.slice(lib.indexOf("async function downloadPackFile"), lib.indexOf("export async function installOfflinePack"));
  assert.match(body, /controller\.abort\(\)/);
  assert.match(body, /reader\.read\(\)/);
  assert.match(body, /reader\.cancel\(\)/);
  assert.ok(body.indexOf("setTimeout") < body.indexOf("reader.read()"), "timer starts before streaming");
  assert.match(lib, /downloadPackFile\(url, PACK_LIMITS\.fileTimeoutMs/);
});
