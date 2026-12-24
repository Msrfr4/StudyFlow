import test from "node:test";
import assert from "node:assert/strict";
import { validateYouTubeUrl } from "../src/engine/integrations.js";

test("valid YouTube Music playlist URL is kept", () => {
  assert.equal(
    validateYouTubeUrl("https://music.youtube.com/playlist?list=PLabc123"),
    "https://music.youtube.com/playlist?list=PLabc123",
  );
});

test("www.youtube.com is canonicalized to youtube.com", () => {
  assert.equal(
    validateYouTubeUrl("https://www.youtube.com/watch?v=abc123&list=PLxyz&t=42s"),
    "https://youtube.com/watch?v=abc123&list=PLxyz&t=42s",
  );
});

test("youtu.be short links keep the start time", () => {
  assert.equal(
    validateYouTubeUrl("https://youtu.be/abc123?t=90"),
    "https://youtu.be/abc123?t=90",
  );
});

test("tracking parameters are stripped, list/v/t are kept", () => {
  assert.equal(
    validateYouTubeUrl(
      "https://music.youtube.com/watch?v=abc123&list=PLxyz&si=share-token&feature=share&utm_source=chat&utm_medium=link&t=1m30s",
    ),
    "https://music.youtube.com/watch?v=abc123&list=PLxyz&t=1m30s",
  );
});

test("explicit default port 443 is accepted and removed", () => {
  assert.equal(
    validateYouTubeUrl("https://youtube.com:443/playlist?list=PLabc"),
    "https://youtube.com/playlist?list=PLabc",
  );
});

test("non-YouTube hosts are rejected", () => {
  assert.throws(() => validateYouTubeUrl("https://evil.example.com/playlist?list=PLabc"));
  assert.throws(() => validateYouTubeUrl("https://youtube.com.evil.example.com/watch?v=abc"));
  assert.throws(() => validateYouTubeUrl("https://notyoutube.com/watch?v=abc"));
});

test("plain http is rejected", () => {
  assert.throws(() => validateYouTubeUrl("http://youtube.com/watch?v=abc123"));
  assert.throws(() => validateYouTubeUrl("http://music.youtube.com/playlist?list=PLabc"));
});

test("embedded credentials (userinfo) are rejected", () => {
  assert.throws(() => validateYouTubeUrl("https://user@youtube.com/watch?v=abc123"));
  assert.throws(() => validateYouTubeUrl("https://user:secret@music.youtube.com/playlist?list=PLabc"));
});

test("non-443 ports are rejected", () => {
  assert.throws(() => validateYouTubeUrl("https://youtube.com:8443/watch?v=abc123"));
});

test("garbage input is rejected", () => {
  assert.throws(() => validateYouTubeUrl("not a url"));
  assert.throws(() => validateYouTubeUrl(""));
});
