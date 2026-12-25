import test from "node:test";
import assert from "node:assert/strict";
import { prepareWorkspaceBackupForRestore, WORKSPACE_BACKUP_TABLES } from "../src/engine/backup-compat.js";

const requiredTables = WORKSPACE_BACKUP_TABLES.filter(name => !["task_resume_points", "brain_dump_items"].includes(name));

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
  assert.equal(prepared.tables.tasks.length, 0);
});

test("new backup keeps saved Resume Points and Brain Dump entries", () => {
  const backup = legacyBackup();
  backup.tables.task_resume_points = [{ task_id: "task-1", note: "Page 42" }];
  backup.tables.brain_dump_items = [{ id: "dump-1", content: "Review EPON" }];
  const prepared = prepareWorkspaceBackupForRestore(backup);
  assert.deepEqual(prepared.tables.task_resume_points, backup.tables.task_resume_points);
  assert.deepEqual(prepared.tables.brain_dump_items, backup.tables.brain_dump_items);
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
  assert.deepEqual(prepared.tables.task_resume_points, []);
});
