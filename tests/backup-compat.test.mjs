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
