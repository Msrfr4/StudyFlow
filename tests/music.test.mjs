import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_TRACK_BYTES,
  createTrackPlayer,
  formatBytes,
  formatTrackTime,
  DEFAULT_LOOP_MODE,
  nextLoopMode,
  normalizeLoopMode,
  nextTrackIndex,
  prevTrackIndex,
  stripExtension,
  totalTrackBytes,
  validateAudioFile,
  audioMimeType,
  buildMusicPlaybackState,
  parseMusicPlaybackState,
  resolveRestoredPlayback,
  shouldPersistPlaybackPosition,
  MUSIC_PLAYBACK_PERSIST_INTERVAL_MS,
} from "../src/engine/music.js";

test("validateAudioFile accepts audio MIME types and known extensions", () => {
  assert.deepEqual(validateAudioFile({ name: "song.mp3", size: 1024, type: "audio/mpeg" }), { ok: true });
  // Android pickers often report no/generic type for these formats.
  assert.deepEqual(validateAudioFile({ name: "song.flac", size: 1024, type: "" }), { ok: true });
  assert.deepEqual(validateAudioFile({ name: "song.M4A", size: 1024, type: "application/octet-stream" }), { ok: true });
  assert.deepEqual(validateAudioFile({ name: "voice-note", size: 1024, type: "audio/webm" }), { ok: true });
  assert.deepEqual(validateAudioFile({ name: "mix.wav", size: MAX_TRACK_BYTES, type: "audio/wav" }), { ok: true });
});

test("validateAudioFile rejects empty, oversized and non-audio files with clear errors", () => {
  assert.match(validateAudioFile({ name: "empty.mp3", size: 0, type: "audio/mpeg" }).error, /empty/);
  assert.match(validateAudioFile({ name: "huge.flac", size: MAX_TRACK_BYTES + 1, type: "audio/flac" }).error, /60 MB/);
  assert.match(validateAudioFile({ name: "notes.pdf", size: 1024, type: "application/pdf" }).error, /does not look like an audio file/);
  assert.equal(validateAudioFile(null).ok, false);
});

test("formatBytes and formatTrackTime render library metadata", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(12 * 1024 * 1024), "12 MB");
  assert.equal(formatBytes(MAX_TRACK_BYTES), "60 MB");

  assert.equal(formatTrackTime(0), "0:00");
  assert.equal(formatTrackTime(65), "1:05");
  assert.equal(formatTrackTime(3599), "59:59");
  assert.equal(formatTrackTime(3725), "1:02:05");
  assert.equal(formatTrackTime(null), "--:--");
  assert.equal(formatTrackTime(Number.NaN), "--:--");
});

test("stripExtension derives a display title from the file name", () => {
  assert.equal(stripExtension("lofi beats.mp3"), "lofi beats");
  assert.equal(stripExtension("my.song.v2.flac"), "my.song.v2");
  assert.equal(stripExtension("no-extension"), "no-extension");
  assert.equal(stripExtension(""), "Untitled track");
});

test("next/prev track index honour loop modes and manual vs auto advance", () => {
  assert.equal(nextTrackIndex(0, 3, "off"), 1);
  assert.equal(nextTrackIndex(2, 3, "off"), -1);
  assert.equal(nextTrackIndex(2, 3, "off", true), -1);
  assert.equal(nextTrackIndex(2, 3, "all"), 0);
  assert.equal(nextTrackIndex(1, 3, "one", true), 1); // repeat-one on track end
  assert.equal(nextTrackIndex(1, 3, "one"), 2); // manual Next still moves
  assert.equal(nextTrackIndex(0, 0, "all"), -1);
  assert.equal(nextTrackIndex(-1, 3, "off"), 0);

  assert.equal(prevTrackIndex(2, 3, "off"), 1);
  assert.equal(prevTrackIndex(0, 3, "off"), -1);
  assert.equal(prevTrackIndex(0, 3, "all"), 2);
  assert.equal(prevTrackIndex(0, 0, "all"), -1);
});

test("loop-all is the default and the mode cycles all -> one -> off", () => {
  assert.equal(DEFAULT_LOOP_MODE, "all");
  assert.equal(normalizeLoopMode(null), "all"); // never chosen: queue repeats
  assert.equal(normalizeLoopMode("bogus"), "all");
  assert.equal(normalizeLoopMode("off"), "off"); // explicit choice respected
  assert.equal(normalizeLoopMode("one"), "one");
  assert.equal(nextLoopMode("all"), "one");
  assert.equal(nextLoopMode("one"), "off");
  assert.equal(nextLoopMode("off"), "all");
  // Queue end with the default mode restarts from the first track.
  assert.equal(nextTrackIndex(2, 3, DEFAULT_LOOP_MODE, true), 0);
  assert.equal(nextTrackIndex(0, 1, DEFAULT_LOOP_MODE, true), 0);
  assert.equal(totalTrackBytes([{ size: 100 }, { size: 250 }, {}]), 350);
  assert.equal(totalTrackBytes(null), 0);
});

test("audioMimeType normalizes missing/generic types from the extension", () => {
  // The real-device bug: MP3 stored with empty/octet-stream type was
  // refused by WebView2 despite valid bytes.
  assert.equal(audioMimeType("019 - سورة مريم.mp3", ""), "audio/mpeg");
  assert.equal(audioMimeType("song.mp3", "application/octet-stream"), "audio/mpeg");
  assert.equal(audioMimeType("song.mp3", "audio/mp3"), "audio/mpeg");
  assert.equal(audioMimeType("song.m4a", "audio/x-m4a"), "audio/mp4");
  assert.equal(audioMimeType("song.flac", undefined), "audio/flac");
  assert.equal(audioMimeType("song.wav", "audio/wav; codecs=1"), "audio/wav");
  assert.equal(audioMimeType("voice-note", "audio/webm"), "audio/webm");
  assert.equal(audioMimeType("mystery.xyz", ""), "application/octet-stream");
});

// --- Async playback controller (createTrackPlayer) ---------------------
// Mock async loader + audio adapter: loads and play() calls are deferred
// promises the test resolves in whatever order a race requires.

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makePlayer() {
  const events = [];
  const loads = []; // { id, resolve, reject } per loadTrack call
  const playCalls = []; // deferred per audio.play() call
  const revoked = []; // { url, srcAtRevoke }
  const audio = {
    src: null,
    playing: false,
    autoPlay: true,
    play() {
      events.push(`play:${audio.src}`);
      const gate = deferred();
      playCalls.push(gate);
      if (audio.autoPlay) gate.resolve();
      // Playback becomes audible when the promise settles, even if the
      // start has since been superseded — the controller must silence it.
      return gate.promise.then(() => { audio.playing = true; });
    },
    pause() { events.push("pause"); audio.playing = false; },
    fadeOutAndPause() { events.push("fade-out-pause"); audio.playing = false; },
    prepareResume() { events.push("prepare-resume"); },
    loadSource(url) { events.push(`src:${url}`); audio.src = url; },
    clearSource() { events.push("clear-src"); audio.src = null; audio.playing = false; },
    fadeIn(ms) { events.push(`fade-in:${ms}`); },
  };
  const player = createTrackPlayer({
    loadTrack: (id) => {
      events.push(`load:${id}`);
      const gate = deferred();
      loads.push({ id, ...gate });
      return gate.promise;
    },
    createObjectUrl: (blob) => { events.push(`create:blob:${blob}`); return `blob:${blob}`; },
    revokeObjectUrl: (url) => { events.push(`revoke:${url}`); revoked.push({ url, srcAtRevoke: audio.src }); },
    audio,
  });
  return { player, audio, events, loads, playCalls, revoked };
}

// Play a track and let its load resolve with a blob named after the id.
async function playLoaded(harness, id) {
  const pending = harness.player.play(id);
  harness.loads.at(-1).resolve(id);
  return pending;
}

test("track player loads, plays and fades in; pause/resume reuse the loaded source", async () => {
  const h = makePlayer();
  const result = await playLoaded(h, "a");
  assert.equal(result.status, "playing");
  assert.deepEqual(
    (({ selectedTrackId, loadedTrackId, pendingTrackId, playing }) =>
      ({ selectedTrackId, loadedTrackId, pendingTrackId, playing }))(h.player.getState()),
    { selectedTrackId: "a", loadedTrackId: "a", pendingTrackId: null, playing: true },
  );
  assert.ok(h.events.includes("fade-in:650"));
  assert.equal(h.revoked.length, 0);

  // Clicking the playing track pauses with a fade-out.
  assert.equal((await h.player.play("a")).status, "paused");
  assert.ok(h.events.includes("fade-out-pause"));
  assert.equal(h.player.getState().playing, false);

  // Clicking it again resumes without reloading the blob.
  const loadsBefore = h.loads.length;
  assert.equal((await h.player.play("a")).status, "playing");
  assert.equal(h.loads.length, loadsBefore);
  assert.ok(h.events.includes("fade-in:550"));
});

test("rapid switch: a stale load resolving last cannot start playback", async () => {
  const h = makePlayer();
  const first = h.player.play("a");
  const second = h.player.play("b");
  assert.equal(h.player.getState().selectedTrackId, "b");
  assert.equal(h.player.getState().pendingTrackId, "b");

  h.loads[1].resolve("b"); // B arrives first and plays
  assert.equal((await second).status, "playing");
  h.loads[0].resolve("a"); // A arrives late and must be dropped
  assert.equal((await first).status, "stale");

  assert.equal(h.audio.src, "blob:b");
  assert.equal(h.audio.playing, true);
  assert.ok(!h.events.includes("create:blob:a"));
  assert.ok(!h.events.includes("src:blob:a"));
  assert.equal(h.player.getState().loadedTrackId, "b");
});

test("double-click same track while loading cancels instead of playing the previous source", async () => {
  const h = makePlayer();
  await playLoaded(h, "a"); // A loaded and playing, src = blob:a
  const loading = h.player.play("b"); // B selected/loading, A still the loaded source
  assert.equal(h.player.getState().loadedTrackId, "a");
  assert.equal(h.audio.playing, false); // old source stopped at switch start

  const playCallsBefore = h.playCalls.length;
  const cancelled = await h.player.play("b"); // second click on B
  assert.equal(cancelled.status, "cancelled");
  assert.equal(h.playCalls.length, playCallsBefore); // blob:a was NOT replayed as "B"
  assert.deepEqual(
    (({ selectedTrackId, loadedTrackId, pendingTrackId, playing }) =>
      ({ selectedTrackId, loadedTrackId, pendingTrackId, playing }))(h.player.getState()),
    { selectedTrackId: "b", loadedTrackId: "a", pendingTrackId: null, playing: false },
  );

  h.loads.at(-1).resolve("b"); // the cancelled load resolves late: dropped
  assert.equal((await loading).status, "stale");
  assert.equal(h.audio.src, "blob:a");

  // Clicking B again loads it for real.
  assert.equal((await playLoaded(h, "b")).status, "playing");
  assert.equal(h.audio.src, "blob:b");
});

test("pause while loading invalidates the pending start", async () => {
  const h = makePlayer();
  const loading = h.player.play("a");
  h.player.pause(); // e.g. user switched to a soundscape
  h.loads[0].resolve("a");
  assert.equal((await loading).status, "stale");
  assert.equal(h.audio.src, null);
  assert.equal(h.audio.playing, false);
  assert.ok(!h.events.some((event) => event.startsWith("play:")));
  assert.equal(h.player.getState().pendingTrackId, null);
  assert.equal(h.player.getState().selectedTrackId, "a"); // still selected, just not started
});

test("a start superseded while play() is pending is silenced when it settles", async () => {
  const h = makePlayer();
  h.audio.autoPlay = false;
  const starting = h.player.play("a");
  h.loads[0].resolve("a");
  await new Promise((resolve) => setImmediate(resolve)); // source swapped, play() pending
  assert.equal(h.audio.src, "blob:a");
  assert.equal(h.player.getState().pendingTrackId, "a");

  h.player.pause(); // pause while starting
  h.playCalls[0].resolve(); // playback begins anyway, then must be silenced
  assert.equal((await starting).status, "stale");
  assert.equal(h.audio.playing, false);
  assert.equal(h.player.getState().playing, false);
  assert.equal(h.player.getState().loadedTrackId, "a"); // kept for a later resume

  h.audio.autoPlay = true;
  assert.equal((await h.player.play("a")).status, "playing");
});

test("object URLs are revoked only after replacement or clearing, never while playing", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  await playLoaded(h, "b");
  // B's source replaced A's before A's URL was revoked.
  assert.ok(h.events.indexOf("src:blob:b") < h.events.indexOf("revoke:blob:a"));
  assert.deepEqual(h.revoked, [{ url: "blob:a", srcAtRevoke: "blob:b" }]);

  h.player.dispose();
  assert.ok(h.events.indexOf("clear-src") < h.events.indexOf("revoke:blob:b"));
  assert.equal(h.revoked.at(-1).srcAtRevoke, null);
  const revokedCount = h.revoked.length;
  h.player.dispose(); // idempotent: no double revoke
  assert.equal(h.revoked.length, revokedCount);
  assert.deepEqual(
    (({ selectedTrackId, loadedTrackId, pendingTrackId, playing }) =>
      ({ selectedTrackId, loadedTrackId, pendingTrackId, playing }))(h.player.getState()),
    { selectedTrackId: null, loadedTrackId: null, pendingTrackId: null, playing: false },
  );
});

test("missing track restores the previous selection with its source intact", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  const missing = h.player.play("gone");
  h.loads.at(-1).resolve(null);
  const result = await missing;
  assert.equal(result.status, "not-found");
  assert.equal(result.restoredTrackId, "a");
  assert.equal(h.player.getState().selectedTrackId, "a");
  assert.equal(h.player.getState().loadedTrackId, "a");
  assert.equal(h.audio.src, "blob:a");
  assert.equal(h.revoked.length, 0);
  // The restored track resumes without reloading.
  const loadsBefore = h.loads.length;
  assert.equal((await h.player.play("a")).status, "playing");
  assert.equal(h.loads.length, loadsBefore);

  // A loader rejection is treated the same as a missing track.
  const h2 = makePlayer();
  const rejected = h2.player.play("x");
  h2.loads[0].reject(new Error("db gone"));
  assert.equal((await rejected).status, "not-found");
  assert.equal(h2.player.getState().selectedTrackId, null);
});

test("play() failure keeps the source loaded so a retry resumes it", async () => {
  const h = makePlayer();
  h.audio.autoPlay = false;
  const starting = h.player.play("a");
  h.loads[0].resolve("a");
  await new Promise((resolve) => setImmediate(resolve));
  h.playCalls[0].reject(new Error("unsupported format"));
  assert.equal((await starting).status, "play-failed");
  assert.equal(h.player.getState().loadedTrackId, "a");
  assert.equal(h.player.getState().selectedTrackId, "a");
  assert.equal(h.revoked.length, 0);

  h.audio.autoPlay = true;
  const loadsBefore = h.loads.length;
  assert.equal((await h.player.play("a")).status, "playing");
  assert.equal(h.loads.length, loadsBefore);
});

test("deleting the selected/playing track stops it and revokes its URL", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  assert.equal(h.player.handleTrackRemoved("other"), false); // unrelated delete: no-op
  assert.equal(h.audio.playing, true);

  assert.equal(h.player.handleTrackRemoved("a"), true);
  assert.equal(h.audio.playing, false);
  assert.equal(h.audio.src, null);
  assert.deepEqual(h.revoked.map((entry) => entry.url), ["blob:a"]);
  assert.equal(h.player.getState().selectedTrackId, null);
  assert.equal(h.player.getState().loadedTrackId, null);
});

test("deleting the pending track cancels its start; deleting the loaded track keeps the pending one", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  const loading = h.player.play("b");
  assert.equal(h.player.handleTrackRemoved("b"), true);
  assert.equal(h.player.getState().pendingTrackId, null);
  assert.equal(h.player.getState().selectedTrackId, null);
  assert.equal(h.player.getState().loadedTrackId, "a"); // previous source untouched
  h.loads.at(-1).resolve("b");
  assert.equal((await loading).status, "stale");
  assert.equal(h.audio.src, "blob:a");

  const h2 = makePlayer();
  await playLoaded(h2, "a");
  const loadingB = h2.player.play("b");
  assert.equal(h2.player.handleTrackRemoved("a"), true); // loaded source deleted mid-switch
  assert.equal(h2.player.getState().loadedTrackId, null);
  assert.equal(h2.player.getState().pendingTrackId, "b");
  assert.deepEqual(h2.revoked.map((entry) => entry.url), ["blob:a"]);
  h2.loads.at(-1).resolve("b");
  assert.equal((await loadingB).status, "playing");
  assert.equal(h2.audio.src, "blob:b");
});

test("retainTracks reconciles selection/pending/loaded against the library", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  assert.equal(h.player.retainTracks(["a", "b"]), false); // still present: no change
  assert.equal(h.audio.playing, true);
  assert.equal(h.player.retainTracks(["b"]), true); // A deleted elsewhere
  assert.equal(h.audio.playing, false);
  assert.equal(h.player.getState().selectedTrackId, null);

  // Pending track survives while the loaded one is reconciled away.
  const h2 = makePlayer();
  await playLoaded(h2, "a");
  const loading = h2.player.play("b");
  assert.equal(h2.player.retainTracks(new Set(["b"])), true);
  assert.equal(h2.player.getState().pendingTrackId, "b");
  h2.loads.at(-1).resolve("b");
  assert.equal((await loading).status, "playing");
});

test("ended/error events from a previous source cannot hijack a switch", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  const loading = h.player.play("b"); // A loaded, B selected + pending
  assert.equal(h.player.markEnded(), false);
  assert.equal(h.player.handleAudioError(), false);
  assert.equal(h.player.getState().pendingTrackId, "b");
  assert.equal(h.player.hasLoadedSelection(), false); // seek/position guard

  h.loads.at(-1).resolve("b");
  assert.equal((await loading).status, "playing");
  assert.equal(h.player.hasLoadedSelection(), true);
  assert.equal(h.player.handleAudioError(), true);
  assert.equal(h.player.getState().playing, false);
  assert.equal(h.player.handleAudioError(), false); // already stopped: no repeat

  assert.equal((await h.player.play("b")).status, "playing"); // resume
  assert.equal(h.player.markEnded(), true);
  assert.equal(h.player.getState().playing, false);
});

test("leaving while a track is starting (dispose) drops the pending load", async () => {
  const h = makePlayer();
  const loading = h.player.play("a");
  h.player.dispose();
  h.loads[0].resolve("a");
  assert.equal((await loading).status, "stale");
  assert.equal(h.audio.src, null);
  assert.equal(h.audio.playing, false);
  assert.ok(!h.events.some((event) => event.startsWith("create:")));
  assert.ok(!h.events.some((event) => event.startsWith("play:")));
});


// --- Playback persistence (restore paused after a restart) -------------

test("playback state round-trips track, position, queue order and loop mode", () => {
  const state = buildMusicPlaybackState({
    trackId: "b", positionSeconds: 83.26, queueIds: ["c", "a", "b"],
    loopMode: "one", kind: "music",
  });
  assert.deepEqual(state, {
    version: 1, trackId: "b", positionSeconds: 83.3,
    queueIds: ["c", "a", "b"], loopMode: "one", kind: "music",
  });
  assert.deepEqual(parseMusicPlaybackState(JSON.stringify(state)), state);
});

test("corrupt playback state degrades to nothing-to-restore, never NaN", () => {
  assert.equal(parseMusicPlaybackState(null), null);
  assert.equal(parseMusicPlaybackState(""), null);
  assert.equal(parseMusicPlaybackState("{not json"), null);
  assert.equal(parseMusicPlaybackState("[1,2]"), null);
  const repaired = parseMusicPlaybackState({
    trackId: 42, positionSeconds: "abc", queueIds: ["a", "a", 7, "", "b"],
    loopMode: "bogus", kind: "weird",
  });
  assert.deepEqual(repaired, {
    version: 1, trackId: null, positionSeconds: 0,
    queueIds: ["a", "b"], loopMode: "all", kind: "music",
  });
  // No track => no position, however large the stored value.
  assert.equal(buildMusicPlaybackState({ trackId: null, positionSeconds: 500 }).positionSeconds, 0);
  assert.equal(buildMusicPlaybackState({ trackId: "a", positionSeconds: -5 }).positionSeconds, 0);
});

test("restore reconciliation keeps saved queue order, drops deleted, appends new", () => {
  const saved = buildMusicPlaybackState({
    trackId: "b", positionSeconds: 40, queueIds: ["c", "gone", "b", "a"], loopMode: "off",
  });
  const resolved = resolveRestoredPlayback(saved, ["a", "b", "c", "new"], { b: 180 });
  assert.deepEqual(resolved.queueIds, ["c", "b", "a", "new"]);
  assert.equal(resolved.trackId, "b");
  assert.equal(resolved.positionSeconds, 40);
  assert.equal(resolved.loopMode, "off");
});

test("deleted saved track restores nothing; end-of-track position resets", () => {
  const saved = buildMusicPlaybackState({ trackId: "gone", positionSeconds: 40, queueIds: ["gone", "a"] });
  const resolved = resolveRestoredPlayback(saved, ["a"]);
  assert.equal(resolved.trackId, null);
  assert.equal(resolved.positionSeconds, 0);
  assert.deepEqual(resolved.queueIds, ["a"]);

  const atEnd = buildMusicPlaybackState({ trackId: "a", positionSeconds: 180, queueIds: ["a"] });
  assert.equal(resolveRestoredPlayback(atEnd, ["a"], new Map([["a", 180]])).positionSeconds, 0);
  assert.equal(resolveRestoredPlayback(atEnd, ["a"], { a: 200 }).positionSeconds, 180);
  // Unknown duration keeps the position.
  assert.equal(resolveRestoredPlayback(atEnd, ["a"]).positionSeconds, 180);
  assert.deepEqual(resolveRestoredPlayback(null, ["x", "y"]).queueIds, ["x", "y"]);
});

test("position persistence is throttled while playing", () => {
  assert.equal(MUSIC_PLAYBACK_PERSIST_INTERVAL_MS, 5000);
  assert.equal(shouldPersistPlaybackPosition(0, 1000), true); // first write
  assert.equal(shouldPersistPlaybackPosition(1000, 1000 + 4999), false);
  assert.equal(shouldPersistPlaybackPosition(1000, 1000 + 5000), true);
  assert.equal(shouldPersistPlaybackPosition(1000, Number.NaN), false);
});

test("restore loads the track paused and never calls play (no autoplay)", async () => {
  const h = makePlayer();
  const restoring = h.player.restore("a");
  assert.equal(h.player.getState().selectedTrackId, "a");
  assert.equal(h.player.getState().pendingTrackId, "a");
  h.loads.at(-1).resolve("a");
  assert.equal((await restoring).status, "restored");
  assert.deepEqual(
    (({ selectedTrackId, loadedTrackId, pendingTrackId, playing }) =>
      ({ selectedTrackId, loadedTrackId, pendingTrackId, playing }))(h.player.getState()),
    { selectedTrackId: "a", loadedTrackId: "a", pendingTrackId: null, playing: false },
  );
  assert.equal(h.audio.src, "blob:a");
  assert.equal(h.audio.playing, false);
  assert.ok(!h.events.some((event) => event.startsWith("play:")));
  assert.ok(!h.events.some((event) => event.startsWith("fade-in")));

  // Pressing Play afterwards resumes the restored source, no reload.
  const loadsBefore = h.loads.length;
  assert.equal((await h.player.play("a")).status, "playing");
  assert.equal(h.loads.length, loadsBefore);
});

test("restore of a missing track restores the previous selection; stale restore is dropped", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  const missing = h.player.restore("gone");
  h.loads.at(-1).resolve(null);
  assert.equal((await missing).status, "not-found");
  assert.equal(h.player.getState().selectedTrackId, "a");
  assert.equal(h.audio.src, "blob:a");

  // User starts another track while a restore is loading: restore loses.
  const h2 = makePlayer();
  const restoring = h2.player.restore("a");
  const playing = playLoaded(h2, "b");
  assert.equal((await playing).status, "playing");
  h2.loads[0].resolve("a");
  assert.equal((await restoring).status, "stale");
  assert.equal(h2.audio.src, "blob:b");
  assert.equal(h2.player.getState().playing, true);
});

test("restoring the loaded track pauses it; restore ignores empty ids", async () => {
  const h = makePlayer();
  await playLoaded(h, "a");
  assert.equal(h.audio.playing, true);
  assert.equal((await h.player.restore("a")).status, "restored");
  assert.equal(h.audio.playing, false);
  assert.equal(h.player.getState().playing, false);
  assert.equal((await h.player.restore(null)).status, "ignored");
});
