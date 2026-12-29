import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CURRENT_APP_VERSION,
  LATEST_RELEASE_API_URL,
  STUDYFLOW_RELEASES_URL,
  compareVersions,
  evaluateLatestRelease,
  isTrustedReleaseUrl,
  parseVersion,
} from "../src/engine/update-check.js";

test("current version constant matches package.json (no drift on bump)", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(CURRENT_APP_VERSION, pkg.version);
  assert.match(LATEST_RELEASE_API_URL, /^https:\/\/api\.github\.com\/repos\/Msrfr4\/StudyFlow\//);
});

test("parseVersion accepts tags and rejects non-semver", () => {
  assert.deepEqual(parseVersion("v0.5.0"), { major: 0, minor: 5, patch: 0, prerelease: [] });
  assert.deepEqual(parseVersion(" 1.2.3-beta.1+build.5 "), {
    major: 1, minor: 2, patch: 3, prerelease: ["beta", "1"],
  });
  for (const bad of ["", "0.5", "v1", "latest", "01.2.3", "1.02.3", "1.2.3-01", "1.2.x", null, 5, {}]) {
    assert.equal(parseVersion(bad), null, JSON.stringify(bad));
  }
});

test("compareVersions orders core, prerelease, and ignores build metadata", () => {
  assert.equal(compareVersions("0.5.0", "0.6.0"), -1);
  assert.equal(compareVersions("v1.0.0", "0.9.9"), 1);
  assert.equal(compareVersions("0.5.0", "v0.5.0+ci.42"), 0);
  assert.equal(compareVersions("1.0.0-rc.1", "1.0.0"), -1);
  assert.equal(compareVersions("1.0.0-alpha", "1.0.0-alpha.1"), -1);
  assert.equal(compareVersions("1.0.0-alpha.1", "1.0.0-alpha.beta"), -1);
  assert.equal(compareVersions("1.0.0-beta.2", "1.0.0-beta.11"), -1);
  assert.equal(compareVersions("1.0.0-beta", "1.0.0-rc.1"), -1);
  assert.equal(compareVersions("not-a-version", "1.0.0"), null);
});

const release = (overrides = {}) => ({
  tag_name: "v0.6.0",
  name: "StudyFlow 0.6.0",
  html_url: "https://github.com/Msrfr4/StudyFlow/releases/tag/v0.6.0",
  draft: false,
  prerelease: false,
  published_at: "2027-01-01T00:00:00Z",
  ...overrides,
});

test("newer release is an update, same is up-to-date, older means ahead", () => {
  const update = evaluateLatestRelease("0.5.0", release());
  assert.equal(update.status, "update-available");
  assert.equal(update.latestVersion, "0.6.0");
  assert.equal(update.releaseUrl, release().html_url);
  assert.equal(evaluateLatestRelease("0.6.0", release()).status, "up-to-date");
  assert.equal(evaluateLatestRelease("0.7.0", release()).status, "ahead");
  // A prerelease of the next version still counts as newer than current.
  assert.equal(
    evaluateLatestRelease("0.5.0", release({ tag_name: "v0.6.0-beta.1" })).status,
    "update-available",
  );
});

test("drafts and malformed payloads never read as an update", () => {
  for (const bad of [null, "v9.9.9", {}, release({ draft: true }), release({ tag_name: "nightly" })]) {
    assert.equal(evaluateLatestRelease("0.5.0", bad).status, "invalid");
  }
});

test("untrusted release URLs fall back to the canonical Releases page", () => {
  for (const url of [
    "https://evil.example/Msrfr4/StudyFlow/releases/tag/v0.6.0",
    "https://github.com/someone-else/StudyFlow/releases/tag/v0.6.0",
    "http://github.com/Msrfr4/StudyFlow/releases/tag/v0.6.0",
    "javascript:alert(1)",
    undefined,
  ]) {
    assert.equal(isTrustedReleaseUrl(url), false, String(url));
    assert.equal(evaluateLatestRelease("0.5.0", release({ html_url: url })).releaseUrl, STUDYFLOW_RELEASES_URL);
  }
  assert.equal(isTrustedReleaseUrl(STUDYFLOW_RELEASES_URL), true);
  assert.equal(isTrustedReleaseUrl(`${STUDYFLOW_RELEASES_URL}/latest`), true);
});
