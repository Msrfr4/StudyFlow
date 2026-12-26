// Pure helpers for the user's own music library (My music).
// Storage lives in src/lib/music-store.ts (IndexedDB); everything here is
// side-effect free so it can be unit-tested in Node.

export const MAX_TRACK_BYTES = 60 * 1024 * 1024; // 60 MB per file

export const AUDIO_EXTENSIONS = ["mp3", "m4a", "wav", "ogg", "flac", "aac", "webm"];

export const LOOP_MODES = ["off", "all", "one"];

export function fileExtension(name) {
  const match = /\.([^.]+)$/.exec(String(name || "").trim());
  return match ? match[1].toLowerCase() : "";
}

const AUDIO_MIME_BY_EXTENSION = {
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg",
  flac: "audio/flac", aac: "audio/aac", webm: "audio/webm",
};

// Canonical MIME for playback. Pickers/IndexedDB can hand back an empty or
// generic type (application/octet-stream); WebView2 then refuses the blob
// even though the bytes are a perfectly good MP3. Extension wins over a
// generic/missing type; a specific audio/* type is kept (codecs params cut).
export function audioMimeType(name, type) {
  const declared = String(type || "").toLowerCase().split(";")[0].trim();
  const byExtension = AUDIO_MIME_BY_EXTENSION[fileExtension(name)];
  if (byExtension && (!declared.startsWith("audio/") || declared === "audio/mp3" || declared === "audio/x-m4a")) {
    return byExtension;
  }
  if (declared.startsWith("audio/")) return declared;
  return byExtension || "application/octet-stream";
}

export function stripExtension(name) {
  const text = String(name || "").trim();
  const stripped = text.replace(/\.[^.]+$/, "").trim();
  return stripped || text || "Untitled track";
}

// Accepts anything the WebView might hand us: a real audio/* MIME type, or
// a known audio extension when the type is missing/generic (common for
// .flac and .m4a files picked on Android).
export function validateAudioFile(file) {
  if (!file || typeof file !== "object") {
    return { ok: false, error: "That file could not be read." };
  }
  const name = String(file.name || "This file");
  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, error: `“${name}” is empty, so it was not added.` };
  }
  if (size > MAX_TRACK_BYTES) {
    return {
      ok: false,
      error: `“${name}” is ${formatBytes(size)}, over the ${formatBytes(MAX_TRACK_BYTES)} per-file limit, so it was not added.`,
    };
  }
  const type = String(file.type || "").toLowerCase();
  const extension = fileExtension(name);
  if (!type.startsWith("audio/") && !AUDIO_EXTENSIONS.includes(extension)) {
    return {
      ok: false,
      error: `“${name}” does not look like an audio file. Supported formats: ${AUDIO_EXTENSIONS.join(", ")}.`,
    };
  }
  return { ok: true };
}

export function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const amount = value / 1024 ** index;
  const rounded = index === 0 ? String(Math.round(amount)) : amount.toFixed(amount >= 100 ? 0 : 1).replace(/\.0$/, "");
  return `${rounded} ${units[index]}`;
}

// m:ss, or h:mm:ss for long mixes. Unknown durations show as --:--.
export function formatTrackTime(seconds) {
  if (seconds === null || seconds === undefined || seconds === "") return "--:--";
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "--:--";
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const paddedSecs = String(secs).padStart(2, "0");
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${paddedSecs}`;
  return `${minutes}:${paddedSecs}`;
}

export function nextLoopMode(mode) {
  const index = LOOP_MODES.indexOf(mode);
  return LOOP_MODES[(index + 1) % LOOP_MODES.length];
}

// Index of the track to play next, or -1 when playback should stop.
// `autoAdvance` is true when a track ended on its own: repeat-one then
// replays the same track, while a manual Next still moves forward.
export function nextTrackIndex(current, count, loopMode = "off", autoAdvance = false) {
  const total = Math.floor(Number(count));
  if (!Number.isFinite(total) || total <= 0) return -1;
  const index = Math.floor(Number(current));
  if (!Number.isFinite(index) || index < 0 || index >= total) return 0;
  if (autoAdvance && loopMode === "one") return index;
  if (index + 1 < total) return index + 1;
  return loopMode === "all" ? 0 : -1;
}

export function prevTrackIndex(current, count, loopMode = "off") {
  const total = Math.floor(Number(count));
  if (!Number.isFinite(total) || total <= 0) return -1;
  const index = Math.floor(Number(current));
  if (!Number.isFinite(index) || index < 0 || index >= total) return total - 1;
  if (index > 0) return index - 1;
  return loopMode === "all" ? total - 1 : -1;
}

export function totalTrackBytes(tracks) {
  if (!Array.isArray(tracks)) return 0;
  return tracks.reduce((sum, track) => sum + (Number(track?.size) > 0 ? Number(track.size) : 0), 0);
}
