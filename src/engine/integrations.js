// Pure, Node-testable helpers for external-service links.
// No Tauri, DOM, or network access belongs in this module.

const YOUTUBE_HOSTS = new Set([
  "music.youtube.com",
  "youtube.com",
  "www.youtube.com",
  "youtu.be",
]);

// Only the parameters needed to identify a video/playlist and its start
// time survive canonicalization. Everything else — including tracking
// parameters such as `si`, `feature`, and `utm_*` — is dropped.
const KEPT_PARAMS = new Set(["list", "v", "t"]);

/**
 * Validate and canonicalize a YouTube / YouTube Music URL.
 *
 * - HTTPS only, on an exact allow-listed host.
 * - `www.youtube.com` is canonicalized to `youtube.com`.
 * - Embedded credentials (userinfo) and non-443 ports are rejected.
 * - Tracking parameters are stripped; only `list`, `v`, and `t` are kept,
 *   and any fragment is dropped.
 *
 * @param {string} input
 * @returns {string} the canonical URL
 */
export function validateYouTubeUrl(input) {
  let url;
  try {
    url = new URL(String(input ?? "").trim());
  } catch {
    throw new Error("Enter a valid YouTube or YouTube Music URL.");
  }

  if (url.protocol !== "https:" || !YOUTUBE_HOSTS.has(url.hostname)) {
    throw new Error("For safety, only YouTube and YouTube Music playlist links are accepted.");
  }
  if (url.username || url.password) {
    throw new Error("YouTube links with embedded credentials are not accepted.");
  }
  // URL normalizes an explicit :443 away for https, so any remaining
  // port is a non-standard one.
  if (url.port && url.port !== "443") {
    throw new Error("YouTube links on non-standard ports are not accepted.");
  }

  if (url.hostname === "www.youtube.com") url.hostname = "youtube.com";
  url.port = "";
  url.hash = "";

  const kept = new URLSearchParams();
  for (const [name, value] of url.searchParams) {
    if (KEPT_PARAMS.has(name) && !kept.has(name)) kept.append(name, value);
  }
  url.search = kept.toString();

  return url.toString();
}
