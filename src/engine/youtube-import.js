// Pure helpers for "Import audio from link" (YouTube -> My music).
import { validateYouTubeUrl } from "./integrations.js";

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Extract the video id from a strict YouTube URL, or throw. */
export function youtubeVideoId(input) {
  const canonical = validateYouTubeUrl(input);
  const url = new URL(canonical);
  let id = null;
  if (url.hostname === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (url.pathname === "/watch") id = url.searchParams.get("v");
  else if (/^\/(shorts|live|embed)\//.test(url.pathname)) id = url.pathname.split("/")[2];
  if (!id || !VIDEO_ID.test(id)) {
    throw new Error("Paste a link to a single YouTube video (playlists are not imported).");
  }
  return id;
}

export function canonicalYoutubeWatchUrl(input) {
  return `https://www.youtube.com/watch?v=${youtubeVideoId(input)}`;
}

/** Parse a yt-dlp progress line: "[download]  42.3% of ..." -> 42.3 */
export function parseYtdlpProgress(line) {
  const match = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(String(line ?? ""));
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : null;
}

const AUDIO_FORMATS = {
  m4a: "audio/mp4", mp4: "audio/mp4", webm: "audio/webm", opus: "audio/opus",
  ogg: "audio/ogg", mp3: "audio/mpeg", aac: "audio/aac",
};

/** Normalize a downloaded container to { extension, mimeType } or null. */
export function audioFormat(extension) {
  const ext = String(extension ?? "").toLowerCase().replace(/^\./, "");
  const mimeType = AUDIO_FORMATS[ext];
  if (!mimeType) return null;
  return { extension: ext === "mp4" ? "m4a" : ext, mimeType };
}

export function safeAudioFileName(title, extension = "m4a") {
  const format = audioFormat(extension) ?? { extension: "m4a" };
  const clean = String(title ?? "").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return `${clean || "Untitled track"}.${format.extension}`;
}
