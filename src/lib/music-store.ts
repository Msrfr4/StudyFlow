// On-device storage for the user's own music (Settings → My music).
//
// Tracks live in IndexedDB (`studyflow-music`, store `tracks`) as Blobs.
// IndexedDB is available in both the Windows WebView2 and the Android
// WebView, works fully offline, and keeps large audio files out of the
// SQLite workspace database. Because of that separation, music is stored
// on this device only and is intentionally NOT part of the workspace
// backup export — the Settings UI says so next to the upload control.

import { audioMimeType, stripExtension, validateAudioFile } from "../engine/music.js";

export interface MusicTrackRecord {
  id: string;
  name: string;
  title: string;
  size: number;
  type: string;
  /** Seconds, or null when the WebView could not read the metadata. */
  duration: number | null;
  addedAt: number;
  blob: Blob;
}

export type MusicTrackMeta = Omit<MusicTrackRecord, "blob">;

/** Fired on window whenever the library changes, so open views refresh. */
export const MUSIC_CHANGED_EVENT = "studyflow-music-changed";

const DB_NAME = "studyflow-music";
const DB_VERSION = 1;
const STORE = "tracks";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("Music storage is not available in this WebView."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      // If another tab/app instance upgrades or deletes the DB, drop the
      // cached handle so the next call reopens cleanly.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Music storage could not be opened."));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error("Music storage is busy in another window. Close it and try again."));
    };
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Music storage request failed."));
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await openDatabase();
  const transaction = db.transaction(STORE, mode);
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("Music storage transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Music storage transaction was aborted."));
  });
  const result = await run(transaction.objectStore(STORE));
  await done;
  return result;
}

function notifyChanged() {
  try {
    window.dispatchEvent(new Event(MUSIC_CHANGED_EVENT));
  } catch {
    /* Non-browser context: nothing to notify. */
  }
}

function toMeta(record: MusicTrackRecord): MusicTrackMeta {
  const { blob: _blob, ...meta } = record;
  return meta;
}

/**
 * Read a track's duration from its metadata without playing it.
 * Resolves to null (never rejects) when the format is unreadable here —
 * the track is still stored and may play fine.
 */
// Re-wrap a blob with its canonical audio MIME type so the WebView accepts
// it for playback/metadata even when the picker or IndexedDB lost the type.
export function typedAudioBlob(name: string, blob: Blob): Blob {
  const type = audioMimeType(name, blob.type);
  return blob.type === type ? blob : new Blob([blob], { type });
}

export function probeDuration(blob: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    let url = "";
    let settled = false;
    const audio = new Audio();
    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.removeAttribute("src");
      if (url) URL.revokeObjectURL(url);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), 8000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const duration = audio.duration;
      finish(Number.isFinite(duration) && duration > 0 ? duration : null);
    };
    audio.onerror = () => finish(null);
    try {
      url = URL.createObjectURL(blob);
      audio.src = url;
    } catch {
      finish(null);
    }
  });
}

export async function listTracks(): Promise<MusicTrackMeta[]> {
  // Cursor walk, collecting metadata only: getAll() would materialize every
  // audio Blob in the library at once just to render titles. The cursor
  // still deserializes one record at a time, but each Blob is dropped
  // immediately instead of the whole library living in memory.
  const db = await openDatabase();
  const metas = await new Promise<MusicTrackMeta[]>((resolve, reject) => {
    const collected: MusicTrackMeta[] = [];
    const transaction = db.transaction(STORE, "readonly");
    transaction.onerror = () => reject(transaction.error ?? new Error("Music storage transaction failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Music storage transaction was aborted."));
    const request = transaction.objectStore(STORE).openCursor();
    request.onerror = () => reject(request.error ?? new Error("Music storage request failed."));
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { resolve(collected); return; }
      collected.push(toMeta(cursor.value as MusicTrackRecord));
      cursor.continue();
    };
  });
  return metas.sort((a, b) => a.addedAt - b.addedAt || a.title.localeCompare(b.title));
}

export async function getTrack(id: string): Promise<MusicTrackRecord | null> {
  const record = await withStore("readonly", (store) =>
    requestToPromise(store.get(id) as IDBRequest<MusicTrackRecord | undefined>),
  );
  if (!record) return null;
  // Tracks stored before MIME normalization may carry an empty/generic
  // blob type; repair it on read so existing uploads play without re-upload.
  const blob = typedAudioBlob(record.name, record.blob);
  return { ...record, type: blob.type, blob };
}

export async function addTrack(file: File): Promise<MusicTrackMeta> {
  const validation = validateAudioFile(file);
  if (!validation.ok) throw new Error(validation.error);
  const typed = typedAudioBlob(file.name, file);
  const duration = await probeDuration(typed);
  const record: MusicTrackRecord = {
    id: typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `track-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    name: file.name,
    title: stripExtension(file.name),
    size: file.size,
    type: typed.type,
    duration,
    addedAt: Date.now(),
    blob: typed,
  };
  try {
    await withStore("readwrite", (store) => requestToPromise(store.put(record)));
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError") {
      throw new Error(`“${file.name}” could not be saved: this device is out of storage space for StudyFlow.`);
    }
    throw error instanceof Error ? error : new Error(`“${file.name}” could not be saved.`);
  }
  notifyChanged();
  return toMeta(record);
}

export async function deleteTrack(id: string): Promise<void> {
  await withStore("readwrite", (store) => requestToPromise(store.delete(id)));
  notifyChanged();
}
