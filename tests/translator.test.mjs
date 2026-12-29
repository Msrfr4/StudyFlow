import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_DETECT, LANGUAGES, OFFLINE_PACK_PAIRS, addEntry, cacheKey,
  canTranslateOffline, chunkText, createLruCache, detectLanguage,
  dictionaryUrl, directionFor, hasEntry, isBundledPair,
  isSingleEnglishWord, languageName, myMemoryUrl, parseDictionaryResponse,
  parseMyMemoryResponse, parseStoredEntries, pickVoice, registryFileUrl,
  resolvePair, selectRegistryModel, toggleEntry,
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
