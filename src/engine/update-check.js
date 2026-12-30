// Pure, Node-testable helpers for the manual update check.
// No Tauri, DOM, or network access belongs in this module: the fetch lives
// in src/lib/update-check.ts, and this module only parses/compares versions
// and validates the release payload GitHub returns.
//
// Two checks share this module: the manual GitHub Releases check in
// Settings, and the launch-time signed-updater check (lib/auto-update.ts)
// which asks before downloading/installing. "Later" only dismisses the
// prompt; it never permanently skips a version.

/**
 * The running app version. Keep in sync with package.json,
 * src-tauri/Cargo.toml, and src-tauri/tauri.conf.json — a Node test
 * asserts this matches package.json so a version bump cannot drift.
 */
export const CURRENT_APP_VERSION = "1.6.1";

export const STUDYFLOW_RELEASES_URL =
  "https://github.com/Msrfr4/StudyFlow/releases";
export const LATEST_RELEASE_API_URL =
  "https://api.github.com/repos/Msrfr4/StudyFlow/releases/latest";

const SEMVER_PATTERN =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Parse a version/tag like "0.6.0", "v0.6.0", or "1.0.0-beta.1+build".
 * Returns { major, minor, patch, prerelease: string[] } or null when the
 * input is not a valid semantic version. Leading zeroes in numeric parts
 * and empty prerelease identifiers are rejected, per semver.
 */
export function parseVersion(input) {
  if (typeof input !== "string") return null;
  const match = SEMVER_PATTERN.exec(input.trim());
  if (!match) return null;
  const [, major, minor, patch, prerelease] = match;
  for (const part of [major, minor, patch]) {
    if (part.length > 1 && part.startsWith("0")) return null;
  }
  const prereleaseParts = prerelease ? prerelease.split(".") : [];
  for (const part of prereleaseParts) {
    if (/^\d+$/.test(part) && part.length > 1 && part.startsWith("0")) return null;
  }
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease: prereleaseParts,
  };
}

function compareParsed(a, b) {
  for (const key of ["major", "minor", "patch"]) {
    if (a[key] !== b[key]) return a[key] < b[key] ? -1 : 1;
  }
  // A release outranks any of its prereleases: 1.0.0 > 1.0.0-rc.1.
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const length = Math.max(a.prerelease.length, b.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    // A shorter prerelease list that is a prefix of the longer one is lower.
    if (index >= a.prerelease.length) return -1;
    if (index >= b.prerelease.length) return 1;
    const left = a.prerelease[index];
    const right = b.prerelease[index];
    if (left === right) continue;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) return Number(left) < Number(right) ? -1 : 1;
    // Numeric identifiers rank below alphanumeric ones.
    if (leftNumeric) return -1;
    if (rightNumeric) return 1;
    return left < right ? -1 : 1;
  }
  return 0;
}

/**
 * Compare two versions/tags: -1 when a < b, 0 when equal (build metadata
 * ignored), 1 when a > b, and null when either side is not valid semver.
 */
export function compareVersions(a, b) {
  const parsedA = parseVersion(a);
  const parsedB = parseVersion(b);
  if (!parsedA || !parsedB) return null;
  return compareParsed(parsedA, parsedB);
}

/** Format a parsed version back to its canonical "x.y.z[-pre]" string. */
export function formatVersion(parsed) {
  if (!parsed) return null;
  const core = `${parsed.major}.${parsed.minor}.${parsed.patch}`;
  return parsed.prerelease.length ? `${core}-${parsed.prerelease.join(".")}` : core;
}

/**
 * Only StudyFlow's own GitHub Releases pages may be opened from the
 * update check. Mirrors the Rust `open_external_url` allowlist, so a
 * tampered API response cannot point the button anywhere else.
 */
export function isTrustedReleaseUrl(input) {
  if (typeof input !== "string") return false;
  let url;
  try {
    url = new URL(input);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.hostname !== "github.com") return false;
  if (url.username || url.password || (url.port && url.port !== "443")) return false;
  const path = url.pathname.replace(/\/$/, "");
  return (
    path === "/Msrfr4/StudyFlow/releases" ||
    path.startsWith("/Msrfr4/StudyFlow/releases/")
  );
}

/**
 * Judge a GitHub "latest release" API payload against the current version.
 *
 * Returns one of:
 * - { status: "update-available", currentVersion, latestVersion, releaseUrl, releaseName }
 * - { status: "up-to-date", ... }   latest release is this version
 * - { status: "ahead", ... }        running a newer build than the latest release
 * - { status: "invalid", currentVersion }  payload/tag unusable; never
 *   treated as an update, so a broken response cannot nag or mislead.
 *
 * Drafts are rejected (the /releases/latest endpoint should not return
 * one, but the payload is untrusted input). An untrusted `html_url`
 * falls back to the canonical Releases page instead of being opened.
 */
export function evaluateLatestRelease(currentVersion, release) {
  const current = parseVersion(currentVersion);
  if (!current || !release || typeof release !== "object" || Array.isArray(release)) {
    return { status: "invalid", currentVersion: formatVersion(current) };
  }
  if (release.draft === true) {
    return { status: "invalid", currentVersion: formatVersion(current) };
  }
  const latest = parseVersion(release.tag_name);
  if (!latest) {
    return { status: "invalid", currentVersion: formatVersion(current) };
  }
  const comparison = compareParsed(latest, current);
  const releaseUrl = isTrustedReleaseUrl(release.html_url)
    ? release.html_url
    : STUDYFLOW_RELEASES_URL;
  return {
    status: comparison > 0 ? "update-available" : comparison < 0 ? "ahead" : "up-to-date",
    currentVersion: formatVersion(current),
    latestVersion: formatVersion(latest),
    releaseUrl,
    releaseName:
      typeof release.name === "string" && release.name.trim()
        ? release.name.trim()
        : `StudyFlow ${formatVersion(latest)}`,
    publishedAt: typeof release.published_at === "string" ? release.published_at : null,
  };
}

export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

/**
 * Launch checks run at most once a day. The timestamp is recorded only
 * after a check actually completes (see lib/auto-update.ts), so a failed
 * or offline attempt does not suppress the next launch's check.
 */
export function shouldCheckForUpdateOnLaunch(lastCheckAt, now = Date.now()) {
  const last = Number(lastCheckAt);
  if (!Number.isFinite(last) || last <= 0) return true;
  return now - last >= UPDATE_CHECK_INTERVAL_MS;
}
