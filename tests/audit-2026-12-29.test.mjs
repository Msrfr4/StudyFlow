import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { applySettingValue, coerceSettingValue } from "../src/engine/settings.js";
import { THEMES, toggledTheme } from "../src/engine/themes.js";
import { MAX_BACKUP_BYTES, assertBackupFileSize, sanitizeBackupSettings } from "../src/engine/backup-compat.js";
import { avatarDimensionsAllowed, centerCropRect, parseImageDimensions } from "../src/engine/profile-avatar.js";
import { audioFormat, safeAudioFileName } from "../src/engine/youtube-import.js";
import { PACK_LIMITS, assertPackSize } from "../src/engine/translator.js";
import { CURRENT_APP_VERSION, shouldCheckForUpdateOnLaunch } from "../src/engine/update-check.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("profile name/avatar settings stay strings (no NaN)", () => {
  const settings = { display_name: "", profile_avatar: "", theme: "deep-tide", daily_goal_minutes: 180, available_days: [1] };
  assert.equal(applySettingValue(settings, "display_name", "Mohamed").display_name, "Mohamed");
  const avatar = "data:image/webp;base64,UklGRg==";
  assert.equal(applySettingValue(settings, "profile_avatar", avatar).profile_avatar, avatar);
  assert.equal(coerceSettingValue("theme", "vampire"), "vampire");
  assert.equal(coerceSettingValue("availability_start", "16:00"), "16:00");
  assert.equal(coerceSettingValue("daily_goal_minutes", "240"), 240);
  assert.deepEqual(coerceSettingValue("available_days", "[1,3]"), [1, 3]);
  assert.match(read("src/App.tsx"), /applySettingValue\(current,key,value\)/);
});

test("every gallery theme round-trips through backup sanitization", () => {
  for (const theme of THEMES) {
    const rows = sanitizeBackupSettings([{ key: "theme", value: theme.id }]);
    assert.equal(rows.find((r) => r.key === "theme").value, theme.id, theme.id);
  }
  // Rust allowlist must name the same 12 + legacy aliases.
  const rust = read("src-tauri/src/lib.rs");
  for (const theme of THEMES) assert.ok(rust.includes(`"${theme.id}"`), `Rust missing ${theme.id}`);
});

test("theme toggle preserves the remembered counterpart", () => {
  assert.equal(toggledTheme("vampire", "sage"), "sage");
  assert.equal(toggledTheme("sage", "vampire"), "vampire");
  assert.equal(toggledTheme("vampire", "ink"), "paper"); // same side ignored
  assert.equal(toggledTheme("vampire", "bogus"), "paper");
  assert.equal(toggledTheme("paper", null), "deep-tide");
});

test("plain backup import size cap", () => {
  assert.equal(MAX_BACKUP_BYTES, 64 * 1024 * 1024);
  assert.doesNotThrow(() => assertBackupFileSize(MAX_BACKUP_BYTES));
  assert.throws(() => assertBackupFileSize(MAX_BACKUP_BYTES + 1), /64 MB/);
  assert.match(read("src/App.tsx"), /assertBackupFileSize\(file\.size\)/);
  assert.match(read("src-tauri/src/lib.rs"), /backup_json\.len\(\) > MAX_BACKUP_BYTES/);
});

test("avatar dimension cap incl. header parsing", () => {
  assert.equal(avatarDimensionsAllowed(800, 600), true);
  assert.equal(avatarDimensionsAllowed(100000, 100000), false);
  assert.equal(avatarDimensionsAllowed(8192, 8192), false); // pixel cap
  assert.equal(centerCropRect(20000, 100), null);
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47], 0);
  png.set([0x49, 0x48, 0x44, 0x52], 12); // IHDR
  new DataView(png.buffer).setUint32(16, 640);
  new DataView(png.buffer).setUint32(20, 480);
  assert.deepEqual(parseImageDimensions(png), { width: 640, height: 480 });
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80]);
  assert.deepEqual(parseImageDimensions(jpeg), { width: 640, height: 480 });
  const webp = new Uint8Array(30);
  webp.set([... "RIFF"].map((c) => c.charCodeAt(0)), 0);
  webp.set([... "WEBP"].map((c) => c.charCodeAt(0)), 8);
  webp.set([... "VP8X"].map((c) => c.charCodeAt(0)), 12);
  webp[24] = 0x7f; webp[27] = 0x3f; // 128x64 stored minus one
  assert.deepEqual(parseImageDimensions(webp), { width: 128, height: 64 });
  assert.equal(parseImageDimensions(new Uint8Array([1, 2, 3])), null);
});

test("youtube format labelling follows the actual container", () => {
  assert.deepEqual(audioFormat("webm"), { extension: "webm", mimeType: "audio/webm" });
  assert.deepEqual(audioFormat("opus"), { extension: "opus", mimeType: "audio/opus" });
  assert.deepEqual(audioFormat("mp4"), { extension: "m4a", mimeType: "audio/mp4" });
  assert.equal(audioFormat("exe"), null);
  assert.equal(safeAudioFileName("Song: Live", "webm"), "Song Live.webm");
  assert.equal(safeAudioFileName("Song", "bogus"), "Song.m4a");
  const rust = read("src-tauri/src/youtube_import.rs");
  for (const needle of ["--ignore-config", "IMPORT_TIMEOUT", "TempDirGuard", "active_generation.compare_exchange", "main_window_only(window.label())"]) {
    assert.ok(rust.includes(needle), `youtube_import missing ${needle}`);
  }
});

test("bergamot pack caps are enforced by helper", () => {
  assert.doesNotThrow(() => assertPackSize(PACK_LIMITS.maxFileBytes, PACK_LIMITS.maxFileBytes, "file"));
  assert.throws(() => assertPackSize(PACK_LIMITS.maxFileBytes + 1, PACK_LIMITS.maxFileBytes, "file"));
  const ts = read("src/lib/translator.ts");
  assert.ok(!ts.includes("if (hash &&"), "hash check must fail closed, not skip");
  assert.match(ts, /no SHA-256 for this pack/);
  assert.match(ts, /fetchWithTimeout/);
});

test("update launch throttle + no permanent skip", () => {
  const now = 1_700_000_000_000;
  assert.equal(shouldCheckForUpdateOnLaunch(null, now), true);
  assert.equal(shouldCheckForUpdateOnLaunch(String(now - 1000), now), false);
  assert.equal(shouldCheckForUpdateOnLaunch(String(now - 25 * 3600_000), now), true);
  const auto = read("src/lib/auto-update.ts");
  assert.ok(!auto.includes("skipVersion"), "Later must not permanently skip");
  assert.ok(auto.indexOf("await check()") < auto.indexOf("setItem(LAST_CHECK_KEY"), "timestamp after check");
  assert.match(read("src/App.tsx"), /updateProgress/);
});

test("CURRENT_APP_VERSION matches package/tauri/cargo", () => {
  const pkg = JSON.parse(read("package.json"));
  const tauri = JSON.parse(read("src-tauri/tauri.conf.json"));
  const cargo = read("src-tauri/Cargo.toml").match(/^version = "([^"]+)"/m)[1];
  assert.equal(CURRENT_APP_VERSION, pkg.version);
  assert.equal(tauri.version, pkg.version);
  assert.equal(cargo, pkg.version);
  // Updater artifacts off until the signing secret exists (CI-green).
  assert.equal(tauri.bundle.createUpdaterArtifacts, false);
});

test("encrypted export uses native dialog, success after write", () => {
  assert.match(read("src/lib/backup.ts"), /exportEncryptedBackupToFile/);
  const app = read("src/App.tsx");
  assert.ok(!app.includes("downloadBackupFile"), "blob download path removed");
  assert.match(read("src/features/BackupSettings.tsx"), /Export cancelled/);
});

test("soundscape errors surface; credits ship in Settings", () => {
  assert.match(read("src/features/AmbiencePlayer.tsx"), /onError:/);
  const settings = read("src/features/BackupSettings.tsx");
  for (const needle of ["About &amp; licenses", "Kai Engel", "Scott Buckley", "MPL-2.0", "Real recordings, not generated audio"]) {
    assert.ok(settings.includes(needle), `credits missing ${needle}`);
  }
  assert.ok(!read("src/features/AppTour.tsx").includes("generated soundscapes"));
});

test("dead QuickCapture and habits CRUD are gone, tables kept", () => {
  for (const path of ["src/features/QuickCapture.tsx", "src/engine/quick-capture.js", "tests/quick-capture.test.mjs"]) {
    assert.equal(existsSync(new URL(`../${path}`, import.meta.url)), false, path);
  }
  assert.ok(!read("src/styles/app.css").includes(".quick-capture"));
  const db = read("src/lib/db.ts");
  assert.ok(!/listHabits|saveHabit|toggleHabit/.test(db));
  assert.ok(read("src-tauri/migrations/001_initial.sql").includes("CREATE TABLE IF NOT EXISTS habits"));
  assert.ok(read("src/engine/backup-compat.js").includes('"habits"'));
});

test("mini windows re-theme live via storage event", () => {
  assert.match(read("src/main.tsx"), /addEventListener\("storage"/);
});
