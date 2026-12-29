import test from "node:test";
import assert from "node:assert/strict";
import { youtubeVideoId, canonicalYoutubeWatchUrl, parseYtdlpProgress, safeAudioFileName } from "../src/engine/youtube-import.js";

test("youtube video id from watch/short/youtu.be/music", () => {
  assert.equal(youtubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=abc"), "dQw4w9WgXcQ");
  assert.equal(youtubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=3"), "dQw4w9WgXcQ");
  assert.equal(youtubeVideoId("https://music.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(youtubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(canonicalYoutubeWatchUrl("https://youtu.be/dQw4w9WgXcQ"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
});

test("rejects playlists, other hosts, http", () => {
  assert.throws(() => youtubeVideoId("https://www.youtube.com/playlist?list=PL1234567890"));
  assert.throws(() => youtubeVideoId("https://evil.example/watch?v=dQw4w9WgXcQ"));
  assert.throws(() => youtubeVideoId("http://www.youtube.com/watch?v=dQw4w9WgXcQ"));
  assert.throws(() => youtubeVideoId("not a url"));
});

test("progress parsing and filename", () => {
  assert.equal(parseYtdlpProgress("[download]  42.3% of 3.50MiB"), 42.3);
  assert.equal(parseYtdlpProgress("[download] 100%"), 100);
  assert.equal(parseYtdlpProgress("hello"), null);
  assert.equal(safeAudioFileName('a/b:c*?"<>|'), "a b c.m4a");
  assert.equal(safeAudioFileName(""), "YouTube audio.m4a");
});
