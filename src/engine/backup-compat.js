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

  for (const table of REQUIRED_WORKSPACE_BACKUP_TABLES) {
    if (!Array.isArray(backup.tables[table])) {
      throw new Error(`Backup is missing the ${table} table.`);
    }
  }

  const tables = { ...backup.tables };
  for (const table of OPTIONAL_WORKSPACE_BACKUP_TABLES) {
    if (!Array.isArray(tables[table])) tables[table] = [];
  }
  return { ...backup, tables };
}
