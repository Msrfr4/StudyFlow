import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { youtubeVideoId, canonicalYoutubeWatchUrl, decodeBase64Bytes, parseYtdlpProgress, safeAudioFileName } from "../src/engine/youtube-import.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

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
  assert.equal(safeAudioFileName(""), "Untitled track.m4a");
});

test("yt-dlp sidecar is declared as bundle.externalBin in the Windows config only", () => {
  // externalBin in the MAIN config is validated for every build target:
  // fresh-checkout `cargo test` on Windows (before the fetch step) and
  // `tauri android init` both failed CI with "resource path
  // `binaries/yt-dlp-<triple>` doesn't exist". The sidecar is a Windows
  // exe, so it belongs in the Windows overlay config.
  const tauri = JSON.parse(read("src-tauri/tauri.conf.json"));
  assert.equal(tauri.bundle.externalBin, undefined);
  const windows = JSON.parse(read("src-tauri/tauri.windows.conf.json"));
  assert.deepEqual(windows.bundle.externalBin, ["binaries/yt-dlp"]);
  // build.rs drops a placeholder so Windows `cargo test` compiles before
  // scripts/fetch-ytdlp.mjs has fetched the real binary.
  const buildRs = read("src-tauri/build.rs");
  assert.ok(buildRs.includes('target.contains("windows")'));
  assert.ok(buildRs.includes("yt-dlp-{target}.exe"));
  // Fetch dest matches the externalBin name + Windows target triple.
  const fetchScript = read("scripts/fetch-ytdlp.mjs");
  assert.ok(fetchScript.includes('"yt-dlp-x86_64-pc-windows-msvc.exe"'));
  assert.match(fetchScript, /const SHA256 = "[0-9a-f]{64}"/);
});

test("non-Windows builds get placeholders instead of a hard failure", () => {
  const fetchScript = read("scripts/fetch-ytdlp.mjs");
  // externalBin in the main config is validated for the build target,
  // so Linux/macOS dev and Android targets need placeholder files.
  for (const triple of [
    "x86_64-unknown-linux-gnu",
    "aarch64-apple-darwin",
    "aarch64-linux-android",
  ]) {
    assert.ok(fetchScript.includes(`"${triple}"`), `missing placeholder ${triple}`);
  }
  assert.ok(fetchScript.includes("ensurePlaceholders()"));
  // Android CI runs on Linux with CI set; a failed Windows-exe download
  // must not fail that build. Only Windows builds hard-fail.
  assert.ok(!fetchScript.includes("process.env.CI"), "CI alone must not require yt-dlp");
  assert.ok(fetchScript.includes('process.platform === "win32"'));
});

test("rust sidecar resolution and process hardening", () => {
  const rust = read("src-tauri/src/youtube_import.rs");
  for (const needle of [
    // Packaged layout (beside exe, triple stripped) + dev fallback to
    // the fetched triple-suffixed file under binaries/.
    'dir.join("yt-dlp.exe")',
    '"yt-dlp-x86_64-pc-windows-msvc.exe"',
    "usable_sidecar",
    // Process hardening.
    "--ignore-config",
    "Stdio::null()",
    "sync_channel",
    "next_bounded_line",
    "create_temp_dir",
    "try_wait",
    // Duration-first metadata print (titles may contain tabs).
    "before_dl:SFYT\\t%(duration)s\\t%(is_live)s\\t%(title)s",
  ]) {
    assert.ok(rust.includes(needle), `youtube_import.rs missing ${needle}`);
  }
});

test("youtube import has no audio size cap and picks best audio", () => {
  const rust = read("src-tauri/src/youtube_import.rs");
  assert.ok(rust.includes('"-f", "ba"'), "best-audio selector");
  assert.ok(!rust.includes('"--max-filesize"'), "no yt-dlp size cap");
  assert.ok(!rust.includes('"--match-filter"'), "no silent-skip filter");
  assert.ok(!rust.includes("MAX_BYTES"), "no Rust byte cap");
  assert.ok(!rust.includes("MAX_TEMP_BYTES"), "no temp-dir size cap");
  assert.ok(rust.includes("no_audio_error"), "specific no-audio errors");
  assert.ok(rust.includes("live stream"), "live streams named specifically");
});

test("base64 audio decodes in chunks at any size", () => {
  const original = Uint8Array.from({ length: 100_003 }, (_, i) => i % 251);
  const base64 = Buffer.from(original).toString("base64");
  assert.deepEqual(decodeBase64Bytes(base64, 1024), original);
  assert.deepEqual(decodeBase64Bytes(""), new Uint8Array());
});
