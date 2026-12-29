// Pure helpers for the user's own music library (My music).
// Storage lives in src/lib/music-store.ts (IndexedDB); everything here is
// side-effect free so it can be unit-tested in Node.

export const MAX_TRACK_BYTES = 60 * 1024 * 1024; // 60 MB per file

export const AUDIO_EXTENSIONS = ["mp3", "m4a", "wav", "ogg", "flac", "aac", "webm", "opus"];

// Loop-all is the default: a queue that ends should restart from the
// first track unless the user explicitly chose repeat-one or off.
export const LOOP_MODES = ["all", "one", "off"];
export const DEFAULT_LOOP_MODE = "all";

export function normalizeLoopMode(saved) {
  return LOOP_MODES.includes(saved) ? saved : DEFAULT_LOOP_MODE;
}

export function fileExtension(name) {
  const match = /\.([^.]+)$/.exec(String(name || "").trim());
  return match ? match[1].toLowerCase() : "";
}

const AUDIO_MIME_BY_EXTENSION = {
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg",
  flac: "audio/flac", aac: "audio/aac", webm: "audio/webm", opus: "audio/opus",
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

/**
 * Async playback controller for the user's music: the single owner of
 * "which track is selected vs actually loaded vs still loading".
 *
 * Every start (load or resume) captures a generation token; pause, stop,
 * a newer start, deletion of the pending/selected track, and dispose all
 * bump the generation. An async step that resumes with a stale token
 * therefore can never create an object URL, swap the audio source, start
 * playback, or report an error for a track the user has moved on from.
 *
 * Identity rules:
 * - `selectedTrackId` is what the UI shows as current. It changes as soon
 *   as a load starts, and is restored if that track turns out missing.
 * - `loadedTrackId` is the track whose object URL is in the audio
 *   element. It only changes after the new source has replaced the old
 *   one, which is also the only moment the old URL is revoked (never
 *   while it is still the playing source).
 * - `pendingTrackId` is a load/resume in flight. Clicking that same
 *   track again cancels the start instead of treating the previous
 *   track's leftover source as if it were this track.
 *
 * The audio adapter is injected so this stays DOM-free and testable:
 *   play(): Promise<void>          start the loaded source
 *   pause(): void                  stop immediately (cancels any fade)
 *   fadeOutAndPause(): void        gentle pause for a playing track
 *   prepareResume(): void          e.g. volume to 0 before a fade-in
 *   loadSource(url): void          point the element at a new URL, muted
 *   clearSource(): void            pause and drop the source
 *   fadeIn(milliseconds): void     ramp volume up after a start
 * `loadTrack(id)` resolves to an opaque blob (or null when missing);
 * `createObjectUrl`/`revokeObjectUrl` manage its URL. `onChange` receives
 * a state snapshot after every transition.
 */
export function createTrackPlayer(options = {}) {
  const {
    loadTrack,
    createObjectUrl,
    revokeObjectUrl,
    audio,
    onChange,
  } = options;

  let generation = 0;
  let selectedTrackId = null;
  let loadedTrackId = null;
  let pendingTrackId = null;
  let playing = false;
  let objectUrl = null;

  const snapshot = () => ({ selectedTrackId, loadedTrackId, pendingTrackId, playing, generation });
  const emit = () => {
    try { onChange?.(snapshot()); } catch { /* A UI listener must not break playback state. */ }
  };
  const invalidate = () => { generation += 1; return generation; };
  const isCurrent = (token) => token === generation;

  // A start that finished after being superseded may already have made
  // the element audible. Silence it — unless a newer track has since
  // taken over the source (loadedTrackId moved on) or the same track is
  // being started again (pendingTrackId is this track once more), in
  // which case pausing would kill the newer intent.
  function silenceStaleStart(trackId) {
    const sourceIsStaleOrGone = loadedTrackId === trackId || loadedTrackId === null;
    if (sourceIsStaleOrGone && pendingTrackId !== trackId && !playing) {
      audio.pause();
    }
  }

  function pause() {
    invalidate();
    const wasPending = pendingTrackId !== null;
    const wasPlaying = playing;
    pendingTrackId = null;
    playing = false;
    emit();
    // Cancelling a pending start (or pausing an already-paused source)
    // stops immediately so nothing fades in over whatever replaced it;
    // only a genuinely playing track gets the gentle fade-out.
    if (!wasPending && wasPlaying && typeof audio.fadeOutAndPause === "function") {
      audio.fadeOutAndPause();
    } else {
      audio.pause();
    }
    return snapshot();
  }

  async function resumeLoaded(trackId) {
    const token = invalidate();
    selectedTrackId = trackId;
    pendingTrackId = trackId;
    playing = false;
    emit();
    audio.prepareResume?.();
    try {
      await audio.play();
    } catch {
      if (!isCurrent(token)) {
        silenceStaleStart(trackId);
        return { status: "stale", trackId };
      }
      pendingTrackId = null;
      playing = false;
      emit();
      return { status: "play-failed", trackId };
    }
    if (!isCurrent(token)) {
      silenceStaleStart(trackId);
      return { status: "stale", trackId };
    }
    pendingTrackId = null;
    playing = true;
    emit();
    audio.fadeIn?.(550);
    return { status: "playing", trackId };
  }

  async function loadAndPlay(trackId) {
    const previousSelectedTrackId = selectedTrackId;
    const token = invalidate();
    selectedTrackId = trackId;
    pendingTrackId = trackId;
    playing = false;
    emit();
    // The previous source stops now, not whenever the new blob arrives:
    // otherwise the old track keeps sounding while the UI already shows
    // the new one as current (and could end/error into the new state).
    audio.pause();

    let blob = null;
    try {
      blob = await loadTrack(trackId);
    } catch {
      blob = null;
    }
    if (!isCurrent(token)) return { status: "stale", trackId };
    if (!blob) {
      // Missing/deleted: the old source is untouched and still loaded,
      // so restoring the previous selection leaves it resumable.
      pendingTrackId = null;
      selectedTrackId = previousSelectedTrackId;
      emit();
      return { status: "not-found", trackId, restoredTrackId: previousSelectedTrackId };
    }

    let url;
    try {
      url = createObjectUrl(blob);
      audio.loadSource(url);
    } catch {
      pendingTrackId = null;
      playing = false;
      emit();
      return { status: "play-failed", trackId };
    }
    // Replace first, revoke second: the old URL is never revoked while
    // it is still the element's source.
    const previousUrl = objectUrl;
    objectUrl = url;
    loadedTrackId = trackId;
    emit();
    if (previousUrl && previousUrl !== url) revokeObjectUrl(previousUrl);

    try {
      await audio.play();
    } catch {
      if (!isCurrent(token)) {
        silenceStaleStart(trackId);
        return { status: "stale", trackId };
      }
      // The source stays loaded (URL kept) so clicking again retries
      // playback of the same track instead of reloading it.
      pendingTrackId = null;
      playing = false;
      emit();
      return { status: "play-failed", trackId };
    }
    if (!isCurrent(token)) {
      silenceStaleStart(trackId);
      return { status: "stale", trackId };
    }
    pendingTrackId = null;
    playing = true;
    emit();
    audio.fadeIn?.(650);
    return { status: "playing", trackId };
  }

  /**
   * Toggle-style entry point used by every play button: clicking the
   * loading track cancels its start, clicking the playing track pauses,
   * clicking the loaded-but-paused track resumes without reloading, and
   * clicking anything else loads it. Resolves to a result object whose
   * status is "playing" | "paused" | "cancelled" | "stale" |
   * "not-found" | "play-failed" | "ignored".
   */
  async function play(trackId) {
    if (!trackId) return { status: "ignored", trackId: trackId ?? null };
    if (pendingTrackId === trackId) {
      pause();
      return { status: "cancelled", trackId };
    }
    if (loadedTrackId === trackId) {
      if (playing && selectedTrackId === trackId) {
        pause();
        return { status: "paused", trackId };
      }
      return resumeLoaded(trackId);
    }
    return loadAndPlay(trackId);
  }

  // Drop the loaded source and its URL (in that order). Identity is
  // cleared first so ended/error events raised by clearing are ignored.
  function clearLoaded() {
    loadedTrackId = null;
    playing = false;
    try {
      audio.clearSource();
    } finally {
      if (objectUrl) revokeObjectUrl(objectUrl);
      objectUrl = null;
    }
  }

  /** Stop everything and forget the selection (leaving the player). */
  function dispose() {
    invalidate();
    pendingTrackId = null;
    selectedTrackId = null;
    clearLoaded();
    emit();
    return snapshot();
  }

  /**
   * A track was deleted from the library. If it was loading, its start
   * is cancelled; if it was selected, the selection clears; if its
   * source is loaded, playback stops and the URL is revoked. Deleting
   * any other track is a no-op. Returns true when state changed.
   */
  function handleTrackRemoved(trackId) {
    if (!trackId) return false;
    const wasPending = pendingTrackId === trackId;
    const wasSelected = selectedTrackId === trackId;
    const wasLoaded = loadedTrackId === trackId;
    if (!wasPending && !wasSelected && !wasLoaded) return false;
    if (wasPending || wasSelected) invalidate();
    if (wasPending) pendingTrackId = null;
    if (wasSelected) {
      selectedTrackId = null;
      playing = false;
    }
    if (wasLoaded) clearLoaded();
    else if (wasPending) audio.pause();
    emit();
    return true;
  }

  /**
   * Reconcile with the library's current track ids (e.g. after a reload
   * that no longer contains the selected track because it was deleted
   * elsewhere). A pending/selected/loaded id that is gone is cleaned up
   * exactly as in handleTrackRemoved; a still-valid pending load of a
   * different track is left alone. Returns true when state changed.
   */
  function retainTracks(validTrackIds) {
    const valid = validTrackIds instanceof Set ? validTrackIds : new Set(validTrackIds || []);
    let changed = false;
    for (const trackId of [pendingTrackId, selectedTrackId, loadedTrackId]) {
      if (trackId && !valid.has(trackId)) {
        changed = handleTrackRemoved(trackId) || changed;
      }
    }
    return changed;
  }

  /**
   * The audio element reported the track ended. Only honoured when the
   * loaded source is the selected track and no start is in flight, so a
   * late "ended" from a previous source cannot skip the new selection.
   */
  function markEnded() {
    if (!loadedTrackId || loadedTrackId !== selectedTrackId || pendingTrackId) return false;
    playing = false;
    emit();
    return true;
  }

  /**
   * The audio element reported a source error. Ignored while a start is
   * in flight (that start's play() rejection reports the failure) and
   * when the loaded source is not the selected, playing track.
   */
  function handleAudioError() {
    if (!loadedTrackId || loadedTrackId !== selectedTrackId || pendingTrackId || !playing) return false;
    playing = false;
    emit();
    return true;
  }

  /** True when seeking/position reads refer to the selected track. */
  function hasLoadedSelection() {
    return Boolean(loadedTrackId) && loadedTrackId === selectedTrackId;
  }

  return {
    play,
    pause,
    dispose,
    handleTrackRemoved,
    retainTracks,
    markEnded,
    handleAudioError,
    hasLoadedSelection,
    getState: snapshot,
  };
}
