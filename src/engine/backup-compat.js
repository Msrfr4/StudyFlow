export const REQUIRED_WORKSPACE_BACKUP_TABLES = [
  "subjects", "tasks", "subtasks", "lectures", "exams", "exam_topics",
  "calendar_events", "planned_blocks", "focus_sessions", "habits", "habit_logs", "settings",
];

export const OPTIONAL_WORKSPACE_BACKUP_TABLES = [
  "task_resume_points", "brain_dump_items", "study_day_markers",
];

export const WORKSPACE_BACKUP_TABLES = [
  ...REQUIRED_WORKSPACE_BACKUP_TABLES,
  ...OPTIONAL_WORKSPACE_BACKUP_TABLES,
];

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertTableRows(table, rows) {
  for (let index = 0; index < rows.length; index += 1) {
    if (!isPlainObject(rows[index])) {
      throw new Error(`Backup table ${table} row ${index} must be an object.`);
    }
  }
}

export function prepareWorkspaceBackupForRestore(backup) {
  if (!backup || typeof backup !== "object") {
    throw new Error("This file is not a valid StudyFlow backup.");
  }
  if (
    backup.application !== "StudyFlow" ||
    backup.formatVersion !== 1 ||
    !backup.tables ||
    typeof backup.tables !== "object" ||
    Array.isArray(backup.tables)
  ) {
    throw new Error("Unsupported backup format. Choose a StudyFlow backup created by this application.");
  }

  const tables = { ...backup.tables };

  for (const table of REQUIRED_WORKSPACE_BACKUP_TABLES) {
    if (!Object.hasOwn(tables, table) || tables[table] === undefined) {
      throw new Error(`Backup is missing the ${table} table.`);
    }
    if (!Array.isArray(tables[table])) {
      throw new Error(`Backup table ${table} must be an array of rows.`);
    }
  }

  for (const table of OPTIONAL_WORKSPACE_BACKUP_TABLES) {
    // A legacy backup predating an optional table simply omits it; that is
    // the only case normalized to empty. A present-but-corrupt value
    // (null, string, object, number) must fail loudly instead of silently
    // discarding the saved rows during restore.
    if (!Object.hasOwn(tables, table) || tables[table] === undefined) {
      tables[table] = [];
    } else if (!Array.isArray(tables[table])) {
      throw new Error(`Backup table ${table} must be an array of rows.`);
    }
  }

  // Every row of every known table must be a plain object. Unknown extra
  // tables/columns are left untouched for format compatibility, but rows
  // inside any array-valued table are still validated.
  for (const [table, rows] of Object.entries(tables)) {
    if (Array.isArray(rows)) assertTableRows(table, rows);
  }

  return { ...backup, tables };
}
