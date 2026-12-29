// Fetch the pinned yt-dlp Windows sidecar at build time (SHA-256 verified),
// like scripts/fetch-bergamot.mjs. The binary is never committed; Tauri
// bundles it via bundle.externalBin. Non-Windows builds skip gracefully
// (the import command reports the missing downloader at runtime).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "2026.12.12";
const SHA256 = "4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6";
const URL = `https://github.com/yt-dlp/yt-dlp/releases/download/${VERSION}/yt-dlp.exe`;
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "src-tauri", "binaries");
const dest = join(dir, "yt-dlp-x86_64-pc-windows-msvc.exe");

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

if (existsSync(dest) && sha256(readFileSync(dest)) === SHA256) {
  console.log(`yt-dlp ${VERSION} already present (hash ok)`);
  process.exit(0);
}
try {
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha256(buf) !== SHA256) throw new Error("SHA-256 mismatch — refusing to bundle");
  mkdirSync(dir, { recursive: true });
  writeFileSync(dest, buf);
  console.log(`yt-dlp ${VERSION} fetched (${(buf.length / 1048576).toFixed(1)} MB, hash ok)`);
} catch (error) {
  if (process.platform === "win32" || process.env.CI) throw error;
  console.warn(`yt-dlp fetch skipped on this platform: ${error.message}`);
  // Tauri externalBin needs the file to exist for `tauri build` config
  // validation on any platform; a placeholder keeps Linux dev builds
  // working while the real binary is fetched on Windows/CI.
  mkdirSync(dir, { recursive: true });
  if (!existsSync(dest)) writeFileSync(dest, "");
}
