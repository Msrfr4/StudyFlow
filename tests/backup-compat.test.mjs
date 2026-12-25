import test from "node:test";
import assert from "node:assert/strict";
import { prepareWorkspaceBackupForRestore, WORKSPACE_BACKUP_TABLES } from "../src/engine/backup-compat.js";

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
