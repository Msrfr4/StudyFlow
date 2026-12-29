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
  // Also on the profile hero, sidebar workspace, and dashboard banner.
  assert.match(app, /profile-avatar">\{avatar\?<img/);
  assert.match(app, /workspace-avatar">\{settings\.profile_avatar\?<img/);
  assert.match(app, /banner-avatar/);
  // Upload / change / remove controls exist on the profile page.
  assert.match(app, /Add picture/);
  assert.match(app, /Change picture/);
  assert.match(app, /removeAvatar/);
});

test("sidebar workspace is a profile card that opens Profile, no dead dropdown", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(app, /className=\{`workspace-switch profile-card/);
  assert.match(app, /profile-card[^>]*onClick=\{openProfile\}/);
  assert.ok(!app.includes('aria-label="Local workspace"'));
  assert.match(app, /settings\.display_name\|\|"My workspace"/);
});

test("profile lives in Settings, no sidebar Profile nav", () => {
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(app, /Profile & connections/);
  assert.doesNotMatch(app, /setPage\("profile"\)/);
  assert.match(app, /id="settings-profile"/);
  assert.match(app, /<ProfileSection connectivity=/);
  assert.match(app, /const openProfile=\(\)=>\{setSettingsFocusProfile\(true\);setMoreOpen\(false\);setPage\("settings"\);\}/);
  assert.match(app, /getElementById\("settings-profile"\)\?\.scrollIntoView/);
});
