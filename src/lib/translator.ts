// Hybrid translation service behind the Translator page, the Focus
// Room translator, and the mini translator window.
//
// Order of attempts for every request:
//   1. LRU cache (localStorage) — instant, works offline.
//   2. Online, when the device reports connectivity: MyMemory's
//      anonymous endpoint, sentence-chunked to its 500-byte request
//      cap, 6 s timeout per chunk.
//   3. Offline, silently, when online is unavailable or fails:
//      Mozilla Bergamot models running in a WASM worker. English <->
//      Arabic is bundled with the app (scripts/fetch-bergamot.mjs
//      downloads it into public/bergamot/ at build time); other pairs
//      work after downloading an offline pack into IndexedDB, and
//      non-English pairs pivot through English.
//
// Pure logic (detection, chunking, response parsing, pack selection)
// lives in engine/translator.js and is unit-tested there.

import {
  BUNDLED_PAIRS, PACK_LIMITS, assertPackSize, cacheKey, canTranslateOffline, chunkText,
  createLruCache, dictionaryUrl, isBundledPair, myMemoryUrl, pairKey,
  parseDictionaryResponse, parseMyMemoryResponse, registryFileUrl,
  selectRegistryModel,
} from "../engine/translator.js";
import type { DictionaryEntry } from "../engine/translator.js";
import { checkConnectivity } from "./integrations";

export type TranslationMode = "online" | "offline" | "cache";

export interface TranslationResult {
  text: string;
  mode: TranslationMode;
  from: string;
  to: string;
}

export interface OfflinePack {
  pair: string;
  from: string;
  to: string;
  installedAt: number;
  totalBytes: number;
}

const ONLINE_TIMEOUT_MS = 6000;
const REGISTRY_URL =
  "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json";
const WORKER_URL = "/bergamot/worker/translator-worker.js";

const cache = createLruCache({
  maxEntries: 200,
  storage: typeof localStorage !== "undefined" ? localStorage : null,
});

// ---------------------------------------------------------------------------
// Connectivity
// ---------------------------------------------------------------------------

let connectivityCache: { at: number; online: boolean } | null = null;

/**
 * True when online translation is worth attempting: the browser
 * reports a network and (inside Tauri) the Rust connectivity probe
 * answers. Cached for 15 s so typing does not probe per keystroke.
 * Outside Tauri (browser preview) there is no probe, so
 * navigator.onLine alone decides.
 */
export async function getOnlineStatus(force = false): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    connectivityCache = { at: Date.now(), online: false };
    return false;
  }
  if (!force && connectivityCache && Date.now() - connectivityCache.at < 15000) {
    return connectivityCache.online;
  }
  const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  const online = inTauri ? await checkConnectivity() : true;
  connectivityCache = { at: Date.now(), online };
  return online;
}

// ---------------------------------------------------------------------------
// Online (MyMemory)
// ---------------------------------------------------------------------------

function abortError(): Error {
  const error = new Error("Translation cancelled.");
  error.name = "AbortError";
  return error;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    return await fetch(url, { signal: controller.signal, credentials: "omit" });
  } catch (error) {
    if (signal?.aborted) throw abortError();
    throw error;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Re-join translated chunks, keeping paragraph breaks from the source. */
function joinTranslated(chunks: string[], translated: string[]): string {
  let out = "";
  chunks.forEach((_chunk, index) => {
    const piece = (translated[index] || "").trim();
    if (!piece) return;
    if (out) out += /\n\s*\n\s*$/.test(chunks[index - 1]) ? "\n\n" : " ";
    out += piece;
  });
  return out;
}

async function translateOnline(
  text: string,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<string> {
  const chunks = chunkText(text);
  const translated: string[] = [];
  for (const chunk of chunks) {
    const response = await fetchWithTimeout(myMemoryUrl(chunk, from, to), ONLINE_TIMEOUT_MS, signal);
    if (!response.ok) {
      const error = new Error(`Online translation failed (${response.status}).`) as Error & { code?: string };
      error.code = response.status === 429 || response.status === 403 ? "quota" : "online";
      throw error;
    }
    translated.push(parseMyMemoryResponse(await response.json()));
  }
  const result = joinTranslated(chunks, translated);
  if (!result) throw new Error("Online translation returned no text.");
  return result;
}

// ---------------------------------------------------------------------------
// Offline packs (IndexedDB)
// ---------------------------------------------------------------------------

const IDB_NAME = "studyflow-translator";
const IDB_VERSION = 1;

interface StoredPackFile {
  part: string;
  sha256: string | null;
  uncompressedHash: string | null;
}

interface StoredPack extends OfflinePack {
  files: StoredPackFile[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("packs")) db.createObjectStore("packs", { keyPath: "pair" });
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbGet<T>(store: string, key: string): Promise<T | null> {
  const db = await openDb();
  try {
    const value = await idbRequest(db.transaction(store, "readonly").objectStore(store).get(key));
    return (value as T) ?? null;
  } finally {
    db.close();
  }
}

async function idbGetAll<T>(store: string): Promise<T[]> {
  const db = await openDb();
  try {
    return await idbRequest(db.transaction(store, "readonly").objectStore(store).getAll()) as T[];
  } finally {
    db.close();
  }
}

export async function listOfflinePacks(): Promise<OfflinePack[]> {
  try {
    const packs = await idbGetAll<StoredPack>("packs");
    return packs
      .map(({ pair, from, to, installedAt, totalBytes }) => ({ pair, from, to, installedAt, totalBytes }))
      .sort((a, b) => a.pair.localeCompare(b.pair));
  } catch {
    return [];
  }
}

/**
 * SHA-256 or throw. Pack verification is fail-closed: when hashing is
 * unavailable the pack is refused, never silently accepted unverified.
 */
async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (!crypto?.subtle) {
    throw new Error("This WebView cannot verify offline pack downloads (no SHA-256), so the pack was not installed.");
  }
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}


async function gunzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  // Some servers (Vite dev) serve .gz with Content-Encoding: gzip, so
  // the browser has already decompressed it; only gunzip real gzip.
  const head = new Uint8Array(buffer.slice(0, 2));
  if (head[0] !== 0x1f || head[1] !== 0x8b) {
    assertPackSize(buffer.byteLength, PACK_LIMITS.maxUncompressedFileBytes, "file");
    return buffer;
  }
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This WebView cannot decompress offline models.");
  }
  // Stream with a cap: a gzip bomb must not expand unbounded in memory.
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.length;
      assertPackSize(total, PACK_LIMITS.maxUncompressedFileBytes, "file (decompressed)");
      parts.push(value);
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out.buffer as ArrayBuffer;
}

export type PackProgress = (loadedBytes: number, totalBytes: number | null, part: string) => void;

/**
 * Download an offline pack for a pair from the Mozilla registry and
 * store it in IndexedDB. The model file is verified against the
 * registry's uncompressed SHA-256; every file's gzipped SHA-256 is
 * recorded and re-verified whenever the pack is loaded.
 */
export async function installOfflinePack(
  from: string,
  to: string,
  onProgress?: PackProgress,
): Promise<OfflinePack> {
  const registryResponse = await fetchWithTimeout(REGISTRY_URL, PACK_LIMITS.registryTimeoutMs);
  if (!registryResponse.ok) throw new Error("Could not reach the Mozilla model registry.");
  const registry = await registryResponse.json();
  const model = selectRegistryModel(registry, from, to);
  if (!model) throw new Error(`No offline pack is available for ${from} → ${to}.`);

  const pair = pairKey(from, to);
  const buffers = new Map<string, ArrayBuffer>();
  const files: StoredPackFile[] = [];
  let totalBytes = 0;

  for (const file of model.files) {
    const url = registryFileUrl(registry, file.path);
    const response = await fetchWithTimeout(url, PACK_LIMITS.fileTimeoutMs);
    if (!response.ok || !response.body) {
      throw new Error(`Pack download failed (${response.status}) for ${file.part}.`);
    }
    const expectedTotal = Number(response.headers.get("content-length")) || null;
    if (expectedTotal !== null) assertPackSize(expectedTotal, PACK_LIMITS.maxFileBytes, `file ${file.part}`);
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        parts.push(value);
        loaded += value.length;
        assertPackSize(loaded, PACK_LIMITS.maxFileBytes, `file ${file.part}`);
        assertPackSize(totalBytes + loaded, PACK_LIMITS.maxTotalBytes, "download");
        onProgress?.(loaded, expectedTotal, file.part);
      }
    }
    const gz = new Uint8Array(loaded);
    let offset = 0;
    for (const part of parts) { gz.set(part, offset); offset += part.length; }
    const buffer = gz.buffer as ArrayBuffer;

    // Fail closed: the model file must carry a registry hash and match
    // it; any file with a registry hash must match. No hash, no pack.
    if (file.part === "model" && !file.uncompressedHash) {
      throw new Error("The Mozilla registry lists no SHA-256 for this pack's model, so it was not installed.");
    }
    if (file.uncompressedHash) {
      const raw = await gunzip(buffer);
      if (file.uncompressedSize && raw.byteLength !== file.uncompressedSize) {
        throw new Error(`Pack file ${file.part} has the wrong size; download discarded.`);
      }
      if ((await sha256Hex(raw)) !== file.uncompressedHash) {
        throw new Error(`Pack file ${file.part} failed its SHA-256 check; download discarded.`);
      }
    }
    buffers.set(file.part, buffer);
    files.push({
      part: file.part,
      sha256: await sha256Hex(buffer),
      uncompressedHash: file.uncompressedHash,
    });
    totalBytes += loaded;
  }

  const pack: StoredPack = {
    pair, from, to, installedAt: Date.now(), totalBytes, files,
  };
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(["packs", "files"], "readwrite");
      transaction.objectStore("packs").put(pack);
      const fileStore = transaction.objectStore("files");
      for (const [part, buffer] of buffers) fileStore.put(buffer, `${pair}:${part}`);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
  refreshOfflineTranslator();
  const { files: _files, ...summary } = pack;
  return summary;
}

export async function removeOfflinePack(pair: string): Promise<void> {
  const pack = await idbGet<StoredPack>("packs", pair);
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(["packs", "files"], "readwrite");
      transaction.objectStore("packs").delete(pair);
      const fileStore = transaction.objectStore("files");
      for (const file of pack?.files || []) fileStore.delete(`${pair}:${file.part}`);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
  refreshOfflineTranslator();
}

// ---------------------------------------------------------------------------
// Offline (Bergamot WASM worker)
// ---------------------------------------------------------------------------

type BergamotModule = typeof import("@mkljczk/bergamot-translator");
type BatchTranslatorInstance = InstanceType<BergamotModule["BatchTranslator"]>;

let bergamotPromise: Promise<BatchTranslatorInstance> | null = null;

/** Drop the worker so the next offline request re-reads the pack list. */
export function refreshOfflineTranslator(): void {
  const pending = bergamotPromise;
  bergamotPromise = null;
  if (pending) {
    pending.then((translator) => translator.delete()).catch(() => { /* Already gone. */ });
  }
}

async function loadBundledPart(pair: string, part: string): Promise<ArrayBuffer> {
  let response: Response;
  try {
    response = await fetch(`/bergamot/models/${pair}/${part}.gz`);
  } catch (cause) {
    throw new Error(
      `Could not load the bundled offline model (${pair}/${part}): ` +
        (cause instanceof Error ? cause.message : String(cause)),
    );
  }
  if (!response.ok) throw new Error(`Bundled offline model missing (${pair}/${part}).`);
  return gunzip(await response.arrayBuffer());
}

async function loadPackParts(pair: string): Promise<Record<string, ArrayBuffer>> {
  const pack = await idbGet<StoredPack>("packs", pair);
  if (!pack) throw new Error(`Offline pack ${pair} is not installed.`);
  const buffers: Record<string, ArrayBuffer> = {};
  for (const file of pack.files) {
    const gz = await idbGet<ArrayBuffer>("files", `${pair}:${file.part}`);
    if (!gz) throw new Error(`Offline pack ${pair} is incomplete; download it again.`);
    // Fail closed: a stored pack without a recorded hash (older build)
    // or with a mismatched one is refused, never loaded unverified.
    if (!file.sha256 || (await sha256Hex(gz)) !== file.sha256) {
      throw new Error(`Offline pack ${pair} failed its SHA-256 check; download it again.`);
    }
    buffers[file.part] = await gunzip(gz);
  }
  return buffers;
}

async function getBergamot(): Promise<BatchTranslatorInstance> {
  if (!bergamotPromise) {
    bergamotPromise = (async () => {
      const { BatchTranslator, TranslatorBacking } = await import("@mkljczk/bergamot-translator");

      // Custom backing: models come from the app bundle (en<->ar) or
      // from IndexedDB packs, never from the network. The registry is
      // just the list of pairs we can actually serve, which is also
      // what lets Bergamot pivot through English.
      class StudyFlowBacking extends TranslatorBacking {
        override async loadModelRegistry() {
          const packs = await listOfflinePacks();
          const pairs = [...BUNDLED_PAIRS, ...packs.map((pack) => pack.pair)];
          return pairs.map((pair) => {
            const [from, to] = pair.split(/-(?=[^-]+$)/);
            return { from, to, files: {} };
          });
        }

        override async loadTranslationModel({ from, to }: { from: string; to: string }) {
          const pair = pairKey(from, to);
          let buffers: Record<string, ArrayBuffer>;
          if (isBundledPair(from, to)) {
            const [model, lex, vocab] = await Promise.all([
              loadBundledPart(pair, "model"),
              loadBundledPart(pair, "lex"),
              loadBundledPart(pair, "vocab"),
            ]);
            buffers = { model, lexicalShortlist: lex, vocab };
          } else {
            buffers = await loadPackParts(pair);
          }
          const vocabs = buffers.vocab
            ? [buffers.vocab]
            : [buffers.srcVocab, buffers.trgVocab];
          if (!buffers.model || !buffers.lexicalShortlist || vocabs.some((vocab) => !vocab)) {
            throw new Error(`Offline model ${pair} is incomplete.`);
          }
          return {
            model: buffers.model,
            shortlist: buffers.lexicalShortlist,
            vocabs,
            config: {},
          };
        }
      }

      // No onerror in options: the backing posts its options to the
      // worker for initialize(), and a function cannot be cloned.
      const options = {
        workerUrl: WORKER_URL,
        pivotLanguage: "en",
        workers: 1,
        batchSize: 1,
        cacheSize: 1000,
        downloadTimeout: 0,
      };
      const backing = new StudyFlowBacking(options);
      const translator = new BatchTranslator(options, backing);
      const onWorkerError = (error: Error) => {
        console.error("Bergamot worker error:", error);
        refreshOfflineTranslator();
      };
      backing.onerror = onWorkerError;
      translator.onerror = onWorkerError;
      return translator;
    })();
    bergamotPromise.catch(() => { bergamotPromise = null; });
  }
  return bergamotPromise;
}

async function translateOffline(text: string, from: string, to: string): Promise<string> {
  // One retry: installing/removing a pack (or a worker error) deletes
  // the translator, which cancels queued requests; a fresh worker
  // serves the retry.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const translator = await getBergamot();
      const response = await translator.translate({ from, to, text, html: false });
      const result = response.target.text.trim();
      if (!result) throw new Error("Offline translation returned no text.");
      return result;
    } catch (error) {
      const cancelled = (error as Error)?.name === "CancelledError";
      if (!cancelled || attempt === 1) {
        if (cancelled) throw new Error("Offline translation was interrupted; try again.");
        throw error;
      }
    }
  }
  throw new Error("Offline translation failed.");
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface TranslateInput {
  text: string;
  from: string;
  to: string;
  signal?: AbortSignal;
}

/**
 * Translate text, online first with a silent offline fallback.
 * Throws only when neither path can serve the pair (or the request
 * was aborted); the message is safe to show in the UI.
 */
export async function translateText({ text, from, to, signal }: TranslateInput): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed) return { text: "", mode: "offline", from, to };
  if (from === to) return { text: trimmed, mode: "offline", from, to };

  const key = cacheKey(from, to, trimmed);
  const cached = cache.get(key);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as { text?: string };
      if (parsed.text) return { text: parsed.text, mode: "cache", from, to };
    } catch { /* Older/corrupt entry: fall through and retranslate. */ }
  }

  const packs = await listOfflinePacks();
  const offlineAvailable = canTranslateOffline(from, to, packs.map((pack) => pack.pair));

  let onlineError: unknown = null;
  if (await getOnlineStatus()) {
    try {
      const result = await translateOnline(trimmed, from, to, signal);
      cache.set(key, JSON.stringify({ text: result, mode: "online" }));
      return { text: result, mode: "online", from, to };
    } catch (error) {
      if (signal?.aborted || (error as Error)?.name === "AbortError") throw abortError();
      onlineError = error; // Silent fallback to offline below.
    }
  }

  if (offlineAvailable) {
    const result = await translateOffline(trimmed, from, to);
    cache.set(key, JSON.stringify({ text: result, mode: "offline" }));
    return { text: result, mode: "offline", from, to };
  }

  if (onlineError) {
    const code = (onlineError as { code?: string })?.code;
    throw new Error(
      code === "quota"
        ? "Online translation quota is finished for today, and no offline pack covers this pair yet."
        : "Online translation is unavailable right now, and no offline pack covers this pair yet.",
    );
  }
  throw new Error(
    "You are offline and no offline pack covers this pair yet. English ↔ Arabic always works offline.",
  );
}

/** Dictionary lookup for a single English word; null when not found. */
export async function lookupDictionary(
  word: string,
  signal?: AbortSignal,
): Promise<DictionaryEntry | null> {
  try {
    const response = await fetchWithTimeout(dictionaryUrl(word), ONLINE_TIMEOUT_MS, signal);
    if (!response.ok) return null;
    return parseDictionaryResponse(await response.json());
  } catch (error) {
    if (signal?.aborted) throw abortError();
    return null;
  }
}
