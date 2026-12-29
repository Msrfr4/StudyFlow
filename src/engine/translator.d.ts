export const AUTO_DETECT: "auto";
export const MYMEMORY_MAX_BYTES: number;
export const ONLINE_CHUNK_TIMEOUT_MS: number;
export const TRANSLATION_DEADLINE_MS: number;
export const ONLINE_CHUNK_CONCURRENCY: number;
export const BUNDLED_PAIRS: string[];
export const OFFLINE_PACK_PAIRS: string[];

export interface TranslatorLanguage {
  code: string;
  name: string;
  native: string;
  tts: string;
  rtl?: boolean;
  onlineCode?: string;
}
export const LANGUAGES: TranslatorLanguage[];
export declare function languageByCode(code: string): TranslatorLanguage | null;
export declare function languageName(code: string): string;
export declare function isRtlLanguage(code: string): boolean;
export declare function directionFor(code: string, text?: string): "ltr" | "rtl";
export declare function pairKey(from: string, to: string): string;
export declare function isBundledPair(from: string, to: string): boolean;
export declare function canTranslateOffline(from: string, to: string, installedPairs?: string[]): boolean;
export type PairAvailabilityStatus = "offline" | "download-pack" | "online-only";
export interface PairAvailability {
  status: PairAvailabilityStatus;
  label: string;
  missingPairs: string[];
}
export declare function pairAvailability(from: string, to: string, installedPairs?: string[]): PairAvailability;

export declare function detectLanguage(text: string): string | null;
export interface ResolvedPair { from: string; to: string; detected: string | null }
export declare function resolvePair(input: { source: string; target: string; text: string }): ResolvedPair;

export declare function chunkText(text: string, maxBytes?: number): string[];
export declare function onlineCode(code: string): string;
export declare function myMemoryUrl(text: string, from: string, to: string): string;
export declare function parseMyMemoryResponse(body: unknown): string;
export declare function remainingMs(deadlineAt: number, now?: number): number;
export declare function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number, signal: AbortSignal) => Promise<R>,
  options?: { signal?: AbortSignal; onProgress?: (completed: number, total: number) => void },
): Promise<R[]>;

export declare function isSingleEnglishWord(text: string): boolean;
export declare function dictionaryUrl(word: string): string;
export interface DictionaryDefinition { definition: string; example: string; synonyms: string[] }
export interface DictionaryMeaning { partOfSpeech: string; definitions: DictionaryDefinition[] }
export interface DictionaryEntry { word: string; phonetic: string; audio: string; meanings: DictionaryMeaning[] }
export declare function parseDictionaryResponse(body: unknown): DictionaryEntry | null;

export declare function cacheKey(from: string, to: string, text: string): string;
export interface LruCache {
  get(key: string): string | null;
  set(key: string, value: string): void;
  readonly size: number;
}
export interface CacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export declare function createLruCache(options?: {
  maxEntries?: number;
  storage?: CacheStorage | null;
  storageKey?: string;
}): LruCache;

export interface TranslatorEntry {
  id: string;
  from: string;
  to: string;
  source: string;
  target: string;
  at: number;
}
export declare function parseStoredEntries(raw: unknown, max?: number): TranslatorEntry[];
export declare function addEntry(list: TranslatorEntry[], entry: Partial<TranslatorEntry> & Pick<TranslatorEntry, "from" | "to" | "source" | "target">, max?: number): TranslatorEntry[];
export declare function hasEntry(list: TranslatorEntry[], entry: Partial<TranslatorEntry> & Pick<TranslatorEntry, "from" | "to" | "source" | "target">): boolean;
export declare function toggleEntry(list: TranslatorEntry[], entry: Partial<TranslatorEntry> & Pick<TranslatorEntry, "from" | "to" | "source" | "target">, max?: number): TranslatorEntry[];

export interface RegistryModelFile {
  part: string;
  path: string;
  uncompressedHash: string | null;
  uncompressedSize: number | null;
}
export interface RegistryModel {
  from: string;
  to: string;
  architecture: string;
  files: RegistryModelFile[];
}
export declare function selectRegistryModel(registry: unknown, from: string, to: string): RegistryModel | null;
export declare function registryFileUrl(registry: unknown, path: string): string;

export declare function ttsTag(code: string): string;
export interface VoiceLike { lang?: string; name?: string }
export declare function pickVoice<T extends VoiceLike>(voices: T[], code: string): T | null;
export type TtsAvailabilityStatus = "available" | "no-voice" | "no-voices" | "unsupported";
export interface TtsAvailability<T extends VoiceLike = VoiceLike> {
  status: TtsAvailabilityStatus;
  voice: T | null;
  message: string;
}
export declare function ttsAvailability<T extends VoiceLike>(voices: T[], code: string, supported?: boolean): TtsAvailability<T>;
export declare const PACK_LIMITS: {
  maxFileBytes: number; maxTotalBytes: number; maxUncompressedFileBytes: number;
  registryTimeoutMs: number; fileTimeoutMs: number;
};
export declare function assertPackSize(bytes: number, limit: number, label: string): void;
export declare function requireSubtleCrypto(cryptoLike: unknown): { digest(algorithm: string, data: BufferSource): Promise<ArrayBuffer> };
export declare function stalePackParts(
  oldFiles: Array<{ part?: string }> | null | undefined,
  newFiles: Array<{ part?: string }> | null | undefined,
): string[];
