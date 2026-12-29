import test from "node:test";
import assert from "node:assert/strict";
import { isEncryptedBackup, prepareWorkspaceBackupForRestore, WORKSPACE_BACKUP_TABLES } from "../src/engine/backup-compat.js";

const optionalTables = ["task_resume_points", "brain_dump_items", "study_day_markers"];
const requiredTables = WORKSPACE_BACKUP_TABLES.filter(name => !optionalTables.includes(name));

function legacyBackup() {
  return {
    application: "StudyFlow",
    formatVersion: 1,
    exportedAt: "2026-12-25T12:00:00.000Z",
    tables: Object.fromEntries(requiredTables.map(name => [name, []])),
  };
}

test("legacy version-1 backup restores with empty new tables", () => {
  const prepared = prepareWorkspaceBackupForRestore(legacyBackup());
  assert.deepEqual(prepared.tables.task_resume_points, []);
  assert.deepEqual(prepared.tables.brain_dump_items, []);
  assert.deepEqual(prepared.tables.study_day_markers, []);
  assert.equal(prepared.tables.tasks.length, 0);
});

test("new backup keeps saved Resume Points and Brain Dump entries", () => {
  const backup = legacyBackup();
  backup.tables.task_resume_points = [{ task_id: "task-1", note: "Page 42" }];
  backup.tables.brain_dump_items = [{ id: "dump-1", content: "Review EPON" }];
  backup.tables.study_day_markers = [{ date: "2026-12-24", day_type: "rest", note: "Recovery day" }];
  const prepared = prepareWorkspaceBackupForRestore(backup);
  assert.deepEqual(prepared.tables.task_resume_points, backup.tables.task_resume_points);
  assert.deepEqual(prepared.tables.brain_dump_items, backup.tables.brain_dump_items);
  assert.deepEqual(prepared.tables.study_day_markers, backup.tables.study_day_markers);
});

test("invalid backups and missing required tables are rejected", () => {
  assert.throws(() => prepareWorkspaceBackupForRestore(null), /valid StudyFlow backup/i);
  const backup = legacyBackup();
  delete backup.tables.tasks;
  assert.throws(() => prepareWorkspaceBackupForRestore(backup), /missing the tasks table/i);
});

test("normalization does not mutate the source backup", () => {
  const backup = legacyBackup();
  const prepared = prepareWorkspaceBackupForRestore(backup);
  assert.equal(Object.hasOwn(backup.tables, "task_resume_points"), false);
  assert.equal(Object.hasOwn(backup.tables, "study_day_markers"), false);
  assert.deepEqual(prepared.tables.task_resume_points, []);
  assert.deepEqual(prepared.tables.study_day_markers, []);
});

test("optional table explicitly undefined is treated as absent", () => {
  const backup = legacyBackup();
  backup.tables.study_day_markers = undefined;
  const prepared = prepareWorkspaceBackupForRestore(backup);
  assert.deepEqual(prepared.tables.study_day_markers, []);
});

test("present but non-array optional tables are rejected, not silently emptied", () => {
  for (const corrupt of [null, "corrupt", { date: "2026-12-24" }, 42, true]) {
    const backup = legacyBackup();
    backup.tables.study_day_markers = corrupt;
    assert.throws(
      () => prepareWorkspaceBackupForRestore(backup),
      /study_day_markers must be an array/i,
      `value ${JSON.stringify(corrupt)} must be rejected`,
    );
  }
  for (const table of optionalTables) {
    const backup = legacyBackup();
    backup.tables[table] = null;
    assert.throws(() => prepareWorkspaceBackupForRestore(backup), new RegExp(`${table} must be an array`, "i"));
  }
});

test("present but non-array required tables are rejected", () => {
  for (const corrupt of [null, "corrupt", {}, 0]) {
    const backup = legacyBackup();
    backup.tables.tasks = corrupt;
    assert.throws(() => prepareWorkspaceBackupForRestore(backup), /tasks must be an array/i);
  }
});

test("every missing required table is rejected by name", () => {
  for (const table of requiredTables) {
    const backup = legacyBackup();
    delete backup.tables[table];
    assert.throws(() => prepareWorkspaceBackupForRestore(backup), new RegExp(`missing the ${table} table`, "i"));
  }
});

test("non-object rows are rejected naming table and index", () => {
  for (const badRow of [null, "row", 7, ["nested"], true]) {
    const backup = legacyBackup();
    backup.tables.tasks = [{ id: "task-1" }, badRow];
    assert.throws(
      () => prepareWorkspaceBackupForRestore(backup),
      /tasks row 1 must be an object/i,
      `row ${JSON.stringify(badRow)} must be rejected`,
    );
  }
  const optionalBad = legacyBackup();
  optionalBad.tables.brain_dump_items = [null];
  assert.throws(() => prepareWorkspaceBackupForRestore(optionalBad), /brain_dump_items row 0 must be an object/i);
});

test("study day markers survive prepare when other optional tables are absent", () => {
  const backup = legacyBackup();
  backup.tables.study_day_markers = [
    { date: "2026-12-24", day_type: "rest", note: "Recovery day" },
    { date: "2026-12-25", day_type: "exception", note: "" },
  ];
  const prepared = prepareWorkspaceBackupForRestore(backup);
  assert.deepEqual(prepared.tables.study_day_markers, backup.tables.study_day_markers);
  assert.deepEqual(prepared.tables.task_resume_points, []);
  assert.deepEqual(prepared.tables.brain_dump_items, []);
});

test("unknown columns and extra tables are preserved for format compatibility", () => {
  const backup = legacyBackup();
  backup.tables.tasks = [{ id: "task-1", title: "Review", future_column: "kept" }];
  backup.tables.future_table = [{ id: "x" }];
  const prepared = prepareWorkspaceBackupForRestore(backup);
  assert.equal(prepared.tables.tasks[0].future_column, "kept");
  assert.deepEqual(prepared.tables.future_table, [{ id: "x" }]);
});

test("restore defaults a missing onboarding_complete instead of bricking boot", () => {
  const backup = legacyBackup();
  backup.tables.settings = [{ key: "theme", value: "light" }];
  const prepared = prepareWorkspaceBackupForRestore(backup);
  const settings = Object.fromEntries(prepared.tables.settings.map(row => [row.key, row.value]));
  assert.equal(settings.onboarding_complete, "false");
  assert.equal(settings.theme, "light");
});

test("restore sanitizes corrupt settings values to migration defaults", () => {
  const backup = legacyBackup();
  backup.tables.settings = [
    { key: "onboarding_complete", value: "yes" },
    { key: "available_days", value: "not-json" },
    { key: "daily_goal_minutes", value: "abc" },
    { key: "preferred_session_minutes", value: "-5" },
    { key: "short_break_minutes", value: "99999" },
    { key: "theme", value: "neon" },
    { key: "availability_start", value: "25:99" },
    { key: "future_setting", value: "kept" },
  ];
  const prepared = prepareWorkspaceBackupForRestore(backup);
  const settings = Object.fromEntries(prepared.tables.settings.map(row => [row.key, row.value]));
  assert.equal(settings.onboarding_complete, "false");
  assert.equal(settings.available_days, "[1,2,3,4,5,6]");
  assert.equal(settings.daily_goal_minutes, "180");
  assert.equal(settings.preferred_session_minutes, "45");
  assert.equal(settings.short_break_minutes, "10");
  assert.equal(settings.theme, "deep-tide");
  assert.equal(settings.availability_start, "16:00");
  assert.equal(settings.future_setting, "kept");
});

test("restore keeps valid settings and dedupes keys (last wins)", () => {
  const backup = legacyBackup();
  backup.tables.settings = [
    { key: "onboarding_complete", value: "true" },
    { key: "available_days", value: "[6,1,1,0]" },
    { key: "daily_goal_minutes", value: "240" },
    { key: "daily_goal_minutes", value: "120" },
  ];
  const prepared = prepareWorkspaceBackupForRestore(backup);
  const settings = Object.fromEntries(prepared.tables.settings.map(row => [row.key, row.value]));
  assert.equal(settings.onboarding_complete, "true");
  assert.equal(settings.available_days, "[0,1,6]");
  assert.equal(settings.daily_goal_minutes, "120");
  assert.equal(prepared.tables.settings.filter(row => row.key === "daily_goal_minutes").length, 1);
});

test("restore rejects settings rows without a key or with nested values", () => {
  const noKey = legacyBackup();
  noKey.tables.settings = [{ value: "dark" }];
  assert.throws(() => prepareWorkspaceBackupForRestore(noKey), /settings/);
  const nested = legacyBackup();
  nested.tables.settings = [{ key: "theme", value: { mode: "dark" } }];
  assert.throws(() => prepareWorkspaceBackupForRestore(nested), /theme/);
});

test("restore rejects non-numeric values in numeric columns", () => {
  const backup = legacyBackup();
  backup.tables.tasks = [{ id: "task-1", title: "Review", estimate_minutes: "abc" }];
  assert.throws(() => prepareWorkspaceBackupForRestore(backup), /tasks row 0.*estimate_minutes/);
  const focus = legacyBackup();
  focus.tables.focus_sessions = [{ id: "s1", elapsed_seconds: "soon" }];
  assert.throws(() => prepareWorkspaceBackupForRestore(focus), /focus_sessions row 0.*elapsed_seconds/);
  // Numeric strings and booleans convert losslessly and stay accepted.
  const ok = legacyBackup();
  ok.tables.tasks = [{ id: "task-1", title: "Review", estimate_minutes: "45", locked: true }];
  assert.equal(prepareWorkspaceBackupForRestore(ok).tables.tasks.length, 1);
});

test("restore repairs an availability window whose start is not before its end", () => {
  const backup = legacyBackup();
  backup.tables.settings = [
    { key: "onboarding_complete", value: "true" },
    { key: "availability_start", value: "23:00" },
    { key: "availability_end", value: "22:00" },
  ];
  const settings = Object.fromEntries(prepareWorkspaceBackupForRestore(backup).tables.settings.map(row => [row.key, row.value]));
  assert.equal(settings.availability_start, "16:00");
  assert.equal(settings.availability_end, "22:00");
  // A lone start after the default end is repaired as a pair too.
  const lone = legacyBackup();
  lone.tables.settings = [{ key: "availability_start", value: "23:30" }];
  const loneSettings = Object.fromEntries(prepareWorkspaceBackupForRestore(lone).tables.settings.map(row => [row.key, row.value]));
  assert.equal(loneSettings.availability_start, "16:00");
  assert.equal(loneSettings.availability_end, "22:00");
});

test("restore defaults fractional minute settings", () => {
  const backup = legacyBackup();
  backup.tables.settings = [{ key: "preferred_session_minutes", value: "45.5" }];
  const settings = Object.fromEntries(prepareWorkspaceBackupForRestore(backup).tables.settings.map(row => [row.key, row.value]));
  assert.equal(settings.preferred_session_minutes, "45");
});

test("encrypted backup envelopes are detected, plain backups are not", () => {
  assert.equal(isEncryptedBackup({
    application: "StudyFlow", format: "encrypted-backup", formatVersion: 1,
    cipher: "AES-256-GCM", kdf: { name: "Argon2id" }, nonce: "AA==", ciphertext: "AA==",
  }), true);
  // A future envelope version still routes to the decryptor, which is the
  // layer that rejects unsupported versions with a clear message.
  assert.equal(isEncryptedBackup({ application: "StudyFlow", format: "encrypted-backup", formatVersion: 99 }), true);
  assert.equal(isEncryptedBackup(legacyBackup()), false);
  assert.equal(isEncryptedBackup({ application: "Other", format: "encrypted-backup" }), false);
  for (const bad of [null, "encrypted-backup", [], 42]) assert.equal(isEncryptedBackup(bad), false);
});
