// Hybrid translation service behind the Translator page, the Focus
// Room translator, and the mini translator window.
//
// Order of attempts for every request:
//   1. LRU cache (localStorage) — instant, works offline.
//   2. Online, when the device reports connectivity: MyMemory's
//      anonymous endpoint, sentence-chunked to its 500-byte request
//      cap, a few chunks in flight at once (order preserved), 6 s
//      timeout per chunk, all inside one overall deadline so a long
//      text cannot hang for minutes; progress is reported per chunk.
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
  BUNDLED_PAIRS, ONLINE_CHUNK_CONCURRENCY, ONLINE_CHUNK_TIMEOUT_MS, PACK_LIMITS,
  TRANSLATION_DEADLINE_MS, assertPackSize, cacheKey, canTranslateOffline, chunkText,
  createLruCache, dictionaryUrl, isBundledPair, mapWithConcurrency, myMemoryUrl,
  pairKey, parseDictionaryResponse, parseMyMemoryResponse, registryFileUrl,
  remainingMs, requireSubtleCrypto, selectRegistryModel, stalePackParts,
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

export interface TranslationProgress {
  phase: "online" | "offline";
  completedChunks: number;
  totalChunks: number;
  /** 0-100, completedChunks / totalChunks. */
  percent: number;
}

export type TranslationProgressCallback = (progress: TranslationProgress) => void;

export interface OfflinePack {
  pair: string;
  from: string;
  to: string;
  installedAt: number;
  totalBytes: number;
}

const ONLINE_TIMEOUT_MS = ONLINE_CHUNK_TIMEOUT_MS;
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
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    return await fetch(url, { signal: controller.signal, credentials: "omit" });
  } catch (error) {
    if (signal?.aborted) throw abortError();
    if (timedOut) {
      // Not an AbortError: a timeout must fall back to offline
      // translation, not look like the user cancelled the request.
      const timeout = new Error("The request timed out.") as Error & { code?: string };
      timeout.name = "TimeoutError";
      timeout.code = "timeout";
      throw timeout;
    }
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

function deadlineError(): Error & { code: string } {
  const error = new Error("Translation timed out.") as Error & { code: string };
  error.name = "TimeoutError";
  error.code = "deadline";
  return error;
}

function emitProgress(
  onProgress: TranslationProgressCallback | undefined,
  phase: TranslationProgress["phase"],
  completedChunks: number,
  totalChunks: number,
): void {
  if (!onProgress) return;
  try {
    onProgress({
      phase,
      completedChunks,
      totalChunks,
      percent: totalChunks > 0 ? Math.round((completedChunks / totalChunks) * 100) : 100,
    });
  } catch { /* Progress reporting must never fail a translation. */ }
}

/**
 * Reject with a deadline error if `promise` has not settled by
 * `deadlineAt`. Used where the underlying work cannot be cancelled
 * (offline WASM, IndexedDB): the caller stops waiting even though
 * the work itself may finish in the background.
 */
async function raceDeadline<T>(promise: Promise<T>, deadlineAt: number): Promise<T> {
  const remaining = remainingMs(deadlineAt);
  if (remaining <= 0) throw deadlineError();
  let timer = 0;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = window.setTimeout(() => reject(deadlineError()), remaining);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

async function translateOnline(
  text: string,
  from: string,
  to: string,
  options: {
    signal?: AbortSignal;
    deadlineAt: number;
    onProgress?: TranslationProgressCallback;
  },
): Promise<string> {
  const { signal, deadlineAt, onProgress } = options;
  const chunks = chunkText(text);
  emitProgress(onProgress, "online", 0, chunks.length);
  // Limited concurrency, order preserved by mapWithConcurrency: a
  // 5,000-character text is ~10-20 chunks, so sequential requests
  // dominated the wait, while unbounded parallelism would hammer
  // the anonymous endpoint (and its quota).
  const translated = await mapWithConcurrency(
    chunks,
    ONLINE_CHUNK_CONCURRENCY,
    async (chunk, _index, chunkSignal) => {
      const remaining = remainingMs(deadlineAt);
      if (remaining <= 0) throw deadlineError();
      let response: Response;
      try {
        response = await fetchWithTimeout(
          myMemoryUrl(chunk, from, to),
          Math.min(ONLINE_CHUNK_TIMEOUT_MS, remaining),
          chunkSignal,
        );
      } catch (error) {
        if (signal?.aborted) throw abortError();
        // A chunk timeout that consumed the rest of the overall
        // deadline is a deadline failure; an earlier per-chunk
        // timeout keeps its own code for the fallback message.
        if ((error as { code?: string })?.code === "timeout" && remainingMs(deadlineAt) <= 0) {
          throw deadlineError();
        }
        throw error;
      }
      if (!response.ok) {
        const error = new Error(`Online translation failed (${response.status}).`) as Error & { code?: string };
        error.code = response.status === 429 || response.status === 403 ? "quota" : "online";
        throw error;
      }
      return parseMyMemoryResponse(await raceDeadline(response.json(), deadlineAt));
    },
    {
      signal,
      onProgress: (completed, total) => emitProgress(onProgress, "online", completed, total),
    },
  );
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
  // globalThis.crypto, not a bare `crypto` reference: where WebCrypto
  // is absent this must reach requireSubtleCrypto and fail closed
  // with a clear message, not throw a ReferenceError.
  const subtle = requireSubtleCrypto(globalThis.crypto);
  const digest = await subtle.digest("SHA-256", buffer);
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
 * Download one pack file with the deadline enforced across BOTH the
 * response headers and the streamed body: a server that sends headers
 * then stalls mid-transfer must not hang the install forever. On
 * timeout the request is aborted and the reader cancelled.
 */
async function downloadPackFile(
  url: string,
  timeoutMs: number,
  onChunk: (loaded: number, total: number | null) => void,
): Promise<Uint8Array> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: "omit" });
    if (!response.ok || !response.body) {
      throw new Error(`Pack download failed (${response.status}).`);
    }
    const expectedTotal = Number(response.headers.get("content-length")) || null;
    if (expectedTotal !== null) assertPackSize(expectedTotal, PACK_LIMITS.maxFileBytes, "file");
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let loaded = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          parts.push(value);
          loaded += value.length;
          assertPackSize(loaded, PACK_LIMITS.maxFileBytes, "file");
          onChunk(loaded, expectedTotal);
        }
      }
    } catch (error) {
      try { await reader.cancel(); } catch { /* already closed */ }
      throw error;
    }
    const out = new Uint8Array(loaded);
    let offset = 0;
    for (const part of parts) { out.set(part, offset); offset += part.length; }
    return out;
  } catch (error) {
    if (timedOut) {
      const timeout = new Error("The pack download timed out.") as Error & { code?: string };
      timeout.name = "TimeoutError";
      timeout.code = "timeout";
      throw timeout;
    }
    throw error;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Download an offline pack for a pair from the Mozilla registry and
 * store it in IndexedDB. The model file is verified against the
 * registry's uncompressed SHA-256; every file's gzipped SHA-256 is
 * recorded and re-verified whenever the pack is loaded.
 *
 * Install is atomic with respect to any previously installed pack
 * for the same pair: everything is downloaded and hash-verified in
 * memory first, and only then written in a single IndexedDB
 * transaction (stale parts of the old pack deleted, new files and
 * finally the pack record put). A failed download, a hash mismatch,
 * missing WebCrypto, or a failed transaction therefore leaves the
 * old pack exactly as it was.
 */
export async function installOfflinePack(
  from: string,
  to: string,
  onProgress?: PackProgress,
): Promise<OfflinePack> {
  // Fail closed before downloading ~25 MB that could never be
  // verified (and before touching any installed pack).
  requireSubtleCrypto(globalThis.crypto);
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
    const gz = await downloadPackFile(url, PACK_LIMITS.fileTimeoutMs, (loaded, expectedTotal) => {
      assertPackSize(totalBytes + loaded, PACK_LIMITS.maxTotalBytes, "download");
      onProgress?.(loaded, expectedTotal, file.part);
    });
    const loaded = gz.length;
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

  // Nothing above this line writes to IndexedDB: the old pack (if
  // any) is still fully intact until every new file is downloaded
  // and verified. Refuse a partial set rather than swapping in a
  // pack that cannot load.
  if (
    buffers.size !== model.files.length
    || files.length !== model.files.length
    || files.some((file) => !file.sha256 || !buffers.has(file.part))
  ) {
    throw new Error("Offline pack download was incomplete; the previous pack was kept.");
  }

  const pack: StoredPack = {
    pair, from, to, installedAt: Date.now(), totalBytes, files,
  };
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(["packs", "files"], "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(
        transaction.error || new Error("Offline pack install was aborted; the previous pack was kept."),
      );
      // Read the old pack inside the same transaction that replaces
      // it, so the swap (delete stale parts, write new files, write
      // the pack record last) commits or rolls back as one unit.
      const packStore = transaction.objectStore("packs");
      const fileStore = transaction.objectStore("files");
      const readOld = packStore.get(pair);
      readOld.onsuccess = () => {
        try {
          const old = readOld.result as StoredPack | undefined;
          for (const part of stalePackParts(old?.files, files)) {
            fileStore.delete(`${pair}:${part}`);
          }
          for (const [part, buffer] of buffers) fileStore.put(buffer, `${pair}:${part}`);
          packStore.put(pack);
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      };
      readOld.onerror = () => reject(readOld.error);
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
      transaction.onabort = () => reject(transaction.error);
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

async function translateOffline(
  text: string,
  from: string,
  to: string,
  deadlineAt: number,
  onProgress?: TranslationProgressCallback,
): Promise<string> {
  emitProgress(onProgress, "offline", 0, 1);
  try {
    const result = await raceDeadline(translateOfflineAttempts(text, from, to), deadlineAt);
    emitProgress(onProgress, "offline", 1, 1);
    return result;
  } catch (error) {
    if ((error as { code?: string })?.code === "deadline") {
      // The WASM request cannot be cancelled directly; dropping the
      // worker cancels queued work and stops a wedged worker from
      // being reused by the next request.
      refreshOfflineTranslator();
    }
    throw error;
  }
}

async function translateOfflineAttempts(text: string, from: string, to: string): Promise<string> {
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
  /** Overall deadline for online + offline fallback (default 30 s). */
  deadlineMs?: number;
  onProgress?: TranslationProgressCallback;
}

/**
 * Translate text, online first with a silent offline fallback.
 * Throws only when neither path can serve the pair (or the request
 * was aborted); the message is safe to show in the UI.
 *
 * One overall deadline covers the whole request. When an offline
 * model can serve the pair, the online attempt gets the deadline
 * minus a reserve (a third of the budget, at most 10 s) so a slow
 * network cannot starve the fallback; with no offline cover, online
 * gets the full budget.
 */
export async function translateText({
  text, from, to, signal, deadlineMs, onProgress,
}: TranslateInput): Promise<TranslationResult> {
  const trimmed = text.trim();
  if (!trimmed) return { text: "", mode: "offline", from, to };
  if (from === to) return { text: trimmed, mode: "offline", from, to };
  if (signal?.aborted) throw abortError();

  const budgetMs = Number.isFinite(deadlineMs) && (deadlineMs as number) > 0
    ? (deadlineMs as number)
    : TRANSLATION_DEADLINE_MS;
  const deadlineAt = Date.now() + budgetMs;

  const key = cacheKey(from, to, trimmed);
  const cached = cache.get(key);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as { text?: string };
      if (parsed.text) return { text: parsed.text, mode: "cache", from, to };
    } catch { /* Older/corrupt entry: fall through and retranslate. */ }
  }

  const packs = await raceDeadline(listOfflinePacks(), deadlineAt);
  const offlineAvailable = canTranslateOffline(from, to, packs.map((pack) => pack.pair));
  const offlineReserveMs = offlineAvailable ? Math.min(10_000, budgetMs / 3) : 0;
  const onlineDeadlineAt = deadlineAt - offlineReserveMs;

  let onlineError: unknown = null;
  let wasOnline = false;
  let onlineWorthTrying = false;
  if (remainingMs(onlineDeadlineAt) > 0) {
    try {
      onlineWorthTrying = await raceDeadline(getOnlineStatus(), onlineDeadlineAt);
    } catch (error) {
      // A hung connectivity probe eats the online budget, not the
      // offline reserve: fall through to the fallback below.
      if (signal?.aborted) throw abortError();
      onlineError = error;
    }
  } else if (!offlineAvailable) {
    onlineError = deadlineError();
  }
  if (onlineWorthTrying) {
    wasOnline = true;
    try {
      const result = await translateOnline(trimmed, from, to, {
        signal,
        deadlineAt: onlineDeadlineAt,
        onProgress,
      });
      cache.set(key, JSON.stringify({ text: result, mode: "online" }));
      return { text: result, mode: "online", from, to };
    } catch (error) {
      if (signal?.aborted || (error as Error)?.name === "AbortError") throw abortError();
      onlineError = error; // Silent fallback to offline below.
    }
  }

  if (offlineAvailable) {
    try {
      const result = await translateOffline(trimmed, from, to, deadlineAt, onProgress);
      cache.set(key, JSON.stringify({ text: result, mode: "offline" }));
      return { text: result, mode: "offline", from, to };
    } catch (error) {
      if ((error as { code?: string })?.code === "deadline") {
        throw new Error(
          "Translation timed out. Try a shorter text, or try again in a moment.",
        );
      }
      throw error;
    }
  }

  if (onlineError) {
    const code = (onlineError as { code?: string })?.code;
    throw new Error(
      code === "quota"
        ? "Online translation quota is finished for today, and no offline pack covers this pair yet."
        : code === "deadline" || code === "timeout"
          ? "Online translation timed out, and no offline pack covers this pair yet. Try a shorter text, or download an offline pack."
          : "Online translation is unavailable right now, and no offline pack covers this pair yet.",
    );
  }
  throw new Error(
    wasOnline
      ? "Online translation is unavailable right now, and no offline pack covers this pair yet."
      : "You are offline and no offline pack covers this pair yet. English ↔ Arabic always works offline.",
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
