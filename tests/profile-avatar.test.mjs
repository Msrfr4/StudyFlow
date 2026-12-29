import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AVATAR_MAX_DATA_URL_LENGTH,
  centerCropRect,
  isAcceptedAvatarFile,
  isValidAvatarDataUrl,
  sanitizeAvatar,
} from "../src/engine/profile-avatar.js";
import { sanitizeBackupSettings } from "../src/engine/backup-compat.js";

const smallPng = "data:image/png;base64,iVBORw0KGgo=";
const smallWebp = "data:image/webp;base64,UklGRg==";

test("avatar data URL validation: small raster only, size capped", () => {
  assert.equal(isValidAvatarDataUrl(smallPng), true);
  assert.equal(isValidAvatarDataUrl(smallWebp), true);
  assert.equal(isValidAvatarDataUrl("data:image/jpeg;base64,/9j/4AAQ"), true);
  assert.equal(isValidAvatarDataUrl(""), false);
  assert.equal(isValidAvatarDataUrl(null), false);
  assert.equal(isValidAvatarDataUrl("https://example.com/me.png"), false);
  assert.equal(isValidAvatarDataUrl("data:image/svg+xml;base64,PHN2Zz4="), false);
  assert.equal(isValidAvatarDataUrl("data:text/html;base64,PHNjcmlwdD4="), false);
  assert.equal(isValidAvatarDataUrl(`data:image/png;base64,${"A".repeat(AVATAR_MAX_DATA_URL_LENGTH)}`), false);
  assert.equal(sanitizeAvatar(smallPng), smallPng);
  assert.equal(sanitizeAvatar("javascript:alert(1)"), "");
});

test("accepted files: png/jpg/webp, size limits, extension fallback", () => {
  assert.equal(isAcceptedAvatarFile({ type: "image/png", name: "me.png", size: 1000 }), true);
  assert.equal(isAcceptedAvatarFile({ type: "image/jpeg", name: "me.jpg", size: 1000 }), true);
  assert.equal(isAcceptedAvatarFile({ type: "image/webp", name: "me.webp", size: 1000 }), true);
  assert.equal(isAcceptedAvatarFile({ type: "", name: "me.JPG", size: 1000 }), true);
  assert.equal(isAcceptedAvatarFile({ type: "image/gif", name: "me.gif", size: 1000 }), false);
  assert.equal(isAcceptedAvatarFile({ type: "image/png", name: "me.png", size: 0 }), false);
  assert.equal(isAcceptedAvatarFile({ type: "image/png", name: "me.png", size: 21 * 1024 * 1024 }), false);
  assert.equal(isAcceptedAvatarFile(null), false);
});

test("center crop is the largest centered square", () => {
  assert.deepEqual(centerCropRect(800, 600), { x: 100, y: 0, size: 600 });
  assert.deepEqual(centerCropRect(600, 800), { x: 0, y: 100, size: 600 });
  assert.deepEqual(centerCropRect(256, 256), { x: 0, y: 0, size: 256 });
  assert.equal(centerCropRect(0, 100), null);
  assert.equal(centerCropRect("x", 100), null);
});

test("backup restore keeps a valid small avatar, drops anything else", () => {
  const rows = sanitizeBackupSettings([
    { key: "profile_avatar", value: smallWebp },
    { key: "display_name", value: "Mohamed" },
  ]);
  assert.equal(rows.find((row) => row.key === "profile_avatar").value, smallWebp);
  const corrupt = sanitizeBackupSettings([
    { key: "profile_avatar", value: "data:image/svg+xml;base64,PHN2Zz4=" },
  ]);
  assert.equal(corrupt.find((row) => row.key === "profile_avatar").value, "");
});

test("avatar shows top-right in the top bar and clicking it opens Profile", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const topActions = app.slice(app.indexOf('className="top-actions"'), app.indexOf("</header>"));
  // Avatar button is the last control in the top bar (top-right).
  assert.ok(topActions.indexOf("avatar-button") > topActions.indexOf("Toggle theme"));
  assert.match(topActions, /className="avatar-button"[^>]*onClick=\{openProfile\}/);
  assert.match(topActions, /settings\.profile_avatar\?<img src=\{settings\.profile_avatar\}/);
  // Fallback initial when no picture is set.
  assert.match(topActions, /firstName\(settings\.display_name\)/);
  // Also in the Settings picture row and dashboard banner (no sidebar card, no hero).
  assert.match(app, /profile-avatar-preview">\{avatar\?<img/);
  assert.match(app, /banner-avatar/);
  // Upload / change / remove controls exist on the profile page.
  assert.match(app, /Add picture/);
  assert.match(app, /Change picture/);
  assert.match(app, /removeAvatar/);
});

test("no sidebar profile card; fresh install is neutral, no demo name", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  // The sidebar-top profile/workspace card was removed entirely; profile
  // access is the top-right avatar button + Settings only.
  assert.doesNotMatch(app, /workspace-switch|profile-card|workspace-avatar|workspace-copy/);
  assert.match(app, /className="avatar-button"[^>]*onClick=\{openProfile\}/);
  // Fresh install: default display name is empty (neutral greeting/avatar
  // initial), never a seeded demo name.
  assert.match(app, /const defaultSettings: Settings = \{[^}]*display_name: ""/);
  assert.doesNotMatch(app, /\bAlex\b/);
  const db = readFileSync(new URL("../src/lib/db.ts", import.meta.url), "utf8");
  assert.doesNotMatch(db, /\bAlex\b/);
  // Demo/sample data must not set a display name either.
  const demo = db.slice(db.indexOf("createDemoData"));
  assert.doesNotMatch(demo.slice(0, demo.indexOf("getStudyRhythmData")), /display_name/);
  // Initial migration seeds no display_name row at all.
  const migration = readFileSync(
    new URL("../src-tauri/migrations/001_initial.sql", import.meta.url), "utf8");
  assert.doesNotMatch(migration, /display_name/);
  assert.doesNotMatch(migration, /\bAlex\b/);
  // Neutral profile fallback copy in Settings for an unnamed user.
  assert.doesNotMatch(app, /profile-hero|Your name and picture/);
  assert.match(app, /placeholder="e\.g\. Your name"/);
  assert.doesNotMatch(app, /e\.g\. Mohamed/);
  // Dead card CSS is gone too.
  const css = readFileSync(new URL("../src/styles/app.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /workspace-switch|profile-card|workspace-avatar|workspace-copy/);
});

test("profile lives in Settings, no sidebar Profile nav", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /Profile & connections/);
  assert.doesNotMatch(app, /setPage\("profile"\)/);
  assert.match(app, /id="settings-profile"/);
  assert.match(app, /<ProfileSection displayName=/);
  assert.doesNotMatch(app, /YouTube Music|Google Calendar|Local workspace|AboutSettings/);
  assert.match(app, /const openProfile=\(\)=>\{setSettingsFocusProfile\(true\);setMoreOpen\(false\);setPage\("settings"\);\}/);
  assert.match(app, /getElementById\("settings-profile"\)\?\.scrollIntoView/);
});
