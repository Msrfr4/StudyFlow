import test from "node:test";
import assert from "node:assert/strict";
import {
  isEncryptedBackup,
  prepareWorkspaceBackupForRestore,
  WORKSPACE_BACKUP_TABLES,
} from "../src/engine/backup-compat.js";

// Frontend half of the backup regression suite. The database half
// (export -> delete -> restore -> compare, invalid backup leaving the
// workspace unchanged, encrypted wrong-password/tamper) lives in the
// Rust tests: `restore_backup_into` tests in src-tauri/src/lib.rs and
// the encrypted-backup tests in src-tauri/src/encrypted_backup.rs,
// both run by `cargo test`. These tests pin what the frontend owns:
// preparing an exported backup for restore without losing Arabic user
// content or the profile avatar, and rejecting invalid files without
// mutating anything.

const AVATAR =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

function exportedBackup() {
  const tables = Object.fromEntries(WORKSPACE_BACKUP_TABLES.map((name) => [name, []]));
  tables.subjects = [{ id: "subject-1", name: "شبكات الحاسب", instructor: "د. أحمد", archived: 0 }];
  tables.tasks = [{
    id: "task-1", title: "مراجعة التوجيه", subject_id: "subject-1",
    estimate_minutes: 90, actual_minutes: 25, locked: 1, notes: "ملاحظة مهمة",
  }];
  tables.task_resume_points = [{ task_id: "task-1", note: "توقفت عند صفحة ٤٢" }];
  tables.brain_dump_items = [{ id: "dump-1", content: "فكرة: ملخص للشبكات", state: "open" }];
  tables.study_day_markers = [{ date: "2026-12-24", day_type: "rest", note: "يوم راحة" }];
  tables.settings = [
    { key: "onboarding_complete", value: "true" },
    { key: "theme", value: "deep-tide" },
    { key: "display_name", value: "محمد المجتبى" },
    { key: "profile_avatar", value: AVATAR },
  ];
  return {
    application: "StudyFlow",
    formatVersion: 1,
    exportedAt: "2026-12-29T00:00:00.000Z",
    tables,
  };
}

function settingsOf(prepared) {
  return Object.fromEntries(prepared.tables.settings.map((row) => [row.key, row.value]));
}

test("exported backup survives a JSON round-trip and restore preparation unchanged", () => {
  // Export writes JSON text; restore reads it back. Arabic text, the
  // avatar data URL, and every table must come through byte-identical.
  const exported = exportedBackup();
  const reparsed = JSON.parse(JSON.stringify(exported));
  const prepared = prepareWorkspaceBackupForRestore(reparsed);
  assert.deepEqual(prepared.tables.subjects, exported.tables.subjects);
  assert.deepEqual(prepared.tables.tasks, exported.tables.tasks);
  assert.deepEqual(prepared.tables.task_resume_points, exported.tables.task_resume_points);
  assert.deepEqual(prepared.tables.brain_dump_items, exported.tables.brain_dump_items);
  assert.deepEqual(prepared.tables.study_day_markers, exported.tables.study_day_markers);
  const settings = settingsOf(prepared);
  assert.equal(settings.display_name, "محمد المجتبى");
  assert.equal(settings.profile_avatar, AVATAR);
  assert.equal(settings.onboarding_complete, "true");
  assert.equal(settings.theme, "deep-tide");
});

test("valid avatar formats are kept; anything else is dropped, never restored raw", () => {
  for (const avatar of [
    AVATAR,
    "data:image/jpeg;base64,/9j/4AAQSkZJRg==",
    "data:image/webp;base64,UklGRg==",
  ]) {
    const backup = exportedBackup();
    backup.tables.settings.find((row) => row.key === "profile_avatar").value = avatar;
    assert.equal(settingsOf(prepareWorkspaceBackupForRestore(backup)).profile_avatar, avatar);
  }
  for (const bad of [
    "https://example.com/avatar.png",
    "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    "data:image/png;base64,not valid base64!!",
    `data:image/png;base64,${"A".repeat(200001)}`,
    "",
  ]) {
    const backup = exportedBackup();
    backup.tables.settings.find((row) => row.key === "profile_avatar").value = bad;
    assert.equal(
      settingsOf(prepareWorkspaceBackupForRestore(backup)).profile_avatar,
      "",
      `avatar ${JSON.stringify(bad.slice(0, 40))} must be dropped`,
    );
  }
});

test("Arabic display name is trimmed and collapsed, not mangled", () => {
  const backup = exportedBackup();
  backup.tables.settings.find((row) => row.key === "display_name").value =
    "  محمد   المجتبى  عمر  ";
  assert.equal(
    settingsOf(prepareWorkspaceBackupForRestore(backup)).display_name,
    "محمد المجتبى عمر",
  );
});

test("invalid backups are rejected without mutating the input or a good backup", () => {
  const good = exportedBackup();
  const goodBefore = JSON.stringify(good);
  const invalids = [
    null,
    "StudyFlow",
    { application: "Other", formatVersion: 1, tables: {} },
    { application: "StudyFlow", formatVersion: 2, tables: {} },
    { application: "StudyFlow", formatVersion: 1, tables: [] },
  ];
  const missingTable = exportedBackup();
  delete missingTable.tables.tasks;
  invalids.push(missingTable);
  const corruptRow = exportedBackup();
  corruptRow.tables.tasks = [{ id: "task-1", estimate_minutes: "تسعون" }];
  invalids.push(corruptRow);
  const corruptSettings = exportedBackup();
  corruptSettings.tables.settings = [{ value: "dark" }];
  invalids.push(corruptSettings);

  for (const invalid of invalids) {
    const before = JSON.stringify(invalid);
    assert.throws(() => prepareWorkspaceBackupForRestore(invalid));
    assert.equal(JSON.stringify(invalid), before, "rejected input must not be mutated");
  }
  // The workspace's good backup is untouched by the failed attempts and
  // still prepares cleanly afterwards.
  assert.equal(JSON.stringify(good), goodBefore);
  assert.equal(settingsOf(prepareWorkspaceBackupForRestore(good)).profile_avatar, AVATAR);
});

test("encrypted envelopes route to decryption; plain backups never do", () => {
  assert.equal(isEncryptedBackup(exportedBackup()), false);
  assert.equal(isEncryptedBackup({
    application: "StudyFlow",
    format: "encrypted-backup",
    formatVersion: 1,
    cipher: "AES-256-GCM",
    kdf: { name: "Argon2id", salt: "AA==" },
    nonce: "AA==",
    ciphertext: "AA==",
  }), true);
});
