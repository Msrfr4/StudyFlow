// Fetch the pinned yt-dlp Windows sidecar at build time (SHA-256 verified),
// like scripts/fetch-bergamot.mjs. The binary is never committed; Tauri
// bundles it via bundle.externalBin ("binaries/yt-dlp" in
// src-tauri/tauri.conf.json), which expects a target-triple-suffixed file
// here (yt-dlp-x86_64-pc-windows-msvc.exe) and installs it beside the app
// executable as yt-dlp.exe.
//
// externalBin lives in the main config, so Tauri validates the sidecar
// file for whatever target is being built — including Linux/macOS dev
// builds and the Android APK build, where the Windows binary is useless.
// For those targets we drop empty placeholders so config validation and
// `cargo check` pass; the runtime resolver rejects empty files and the
// import command reports the missing downloader instead of spawning a
// placeholder. Only a Windows (or explicitly required) build hard-fails
// when the real binary cannot be fetched/verified.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "2026.12.12";
const SHA256 = "4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6";
const URL = `https://github.com/yt-dlp/yt-dlp/releases/download/${VERSION}/yt-dlp.exe`;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "src-tauri", "binaries");
const dest = join(dir, "yt-dlp-x86_64-pc-windows-msvc.exe");

// Targets whose builds must not break for lack of a Windows sidecar:
// desktop dev hosts + every Android ABI Tauri can target.
const PLACEHOLDER_TRIPLES = [
  "x86_64-unknown-linux-gnu",
  "aarch64-unknown-linux-gnu",
  "x86_64-apple-darwin",
  "aarch64-apple-darwin",
  "aarch64-linux-android",
  "armv7-linux-androideabi",
  "i686-linux-android",
  "x86_64-linux-android",
];

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function ensurePlaceholders() {
  mkdirSync(dir, { recursive: true });
  for (const triple of PLACEHOLDER_TRIPLES) {
    const placeholder = join(dir, `yt-dlp-${triple}`);
    if (!existsSync(placeholder)) writeFileSync(placeholder, "");
  }
}

// The real binary is mandatory only when this build will actually ship
// it: a Windows host, a Windows target triple (cross-build), or an
// explicit opt-in. A plain CI flag is not enough — the Android workflow
// runs on Linux CI and must not fail because a Windows exe download did.
const targetTriple = process.env.TAURI_ENV_TARGET_TRIPLE ?? "";
const required =
  process.platform === "win32" ||
  targetTriple.includes("windows") ||
  process.env.STUDYFLOW_REQUIRE_YTDLP === "1";

ensurePlaceholders();

if (existsSync(dest) && sha256(readFileSync(dest)) === SHA256) {
  console.log(`yt-dlp ${VERSION} already present (hash ok)`);
  process.exit(0);
}
try {
  const res = await fetch(URL, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== SHA256) throw new Error("SHA-256 mismatch — refusing to bundle");
  // Write-then-rename so an interrupted build never leaves a truncated
  // binary at the dest path for the bundler to pick up.
  const tmp = `${dest}.tmp-${process.pid}`;
  writeFileSync(tmp, buf);
  renameSync(tmp, dest);
  console.log(`yt-dlp ${VERSION} fetched (${(buf.length / 1048576).toFixed(1)} MB, hash ok)`);
} catch (error) {
  if (required) throw error;
  console.warn(`yt-dlp fetch skipped on this platform: ${error.message}`);
  // Placeholder at the Windows dest too, so even a Windows-target config
  // check from this host passes; a later Windows build re-fetches because
  // the placeholder fails the hash check above, and the runtime resolver
  // refuses to spawn an empty file.
  if (!existsSync(dest)) writeFileSync(dest, "");
}
