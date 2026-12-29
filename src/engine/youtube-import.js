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

export function safeAudioFileName(title) {
  const clean = String(title ?? "").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return `${clean || "YouTube audio"}.m4a`;
}
