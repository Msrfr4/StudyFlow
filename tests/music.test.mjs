import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_TRACK_BYTES,
  formatBytes,
  formatTrackTime,
  nextLoopMode,
  nextTrackIndex,
  prevTrackIndex,
  stripExtension,
  totalTrackBytes,
  validateAudioFile,
  audioMimeType,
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

test("loop mode cycles off -> all -> one and total bytes sums the library", () => {
  assert.equal(nextLoopMode("off"), "all");
  assert.equal(nextLoopMode("all"), "one");
  assert.equal(nextLoopMode("one"), "off");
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
