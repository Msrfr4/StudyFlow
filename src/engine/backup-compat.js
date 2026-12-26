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

// Settings are the one table whose *values* the app parses on every boot
// (getSettings JSON-parses available_days, Number()s the minute settings,
// and initializeDatabase requires onboarding_complete). A backup with
// corrupt settings must therefore be repaired BEFORE anything is
// committed, or the restore would "succeed" and then brick the next boot.
// Policy: known keys with invalid values fall back to the same defaults
// the initial migration seeds; a missing onboarding_complete is added as
// "false"; duplicate keys collapse (last wins, matching upsert order);
// unknown keys pass through untouched for forward compatibility.
export const SETTINGS_DEFAULTS = {
  theme: "dark",
  daily_goal_minutes: "180",
  preferred_session_minutes: "45",
  short_break_minutes: "10",
  long_break_minutes: "20",
  available_days: "[1,2,3,4,5,6]",
  availability_start: "16:00",
  availability_end: "22:00",
  onboarding_complete: "false",
};
const NUMERIC_SETTINGS = ["daily_goal_minutes", "preferred_session_minutes", "short_break_minutes", "long_break_minutes"];

function sanitizeSettingValue(key, value) {
  const fallback = SETTINGS_DEFAULTS[key];
  if (fallback === undefined) return value;
  const text = typeof value === "string" ? value : value == null ? "" : String(value);
  if (key === "onboarding_complete") return text === "true" || text === "false" ? text : fallback;
  if (key === "theme") return text === "dark" || text === "light" ? text : fallback;
  if (NUMERIC_SETTINGS.includes(key)) {
    const number = Number(text);
    return Number.isFinite(number) && number > 0 && number <= 24 * 60 ? String(number) : fallback;
  }
  if (key === "available_days") {
    try {
      const days = JSON.parse(text);
      if (Array.isArray(days) && days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) {
        return JSON.stringify([...new Set(days)].sort((a, b) => a - b));
      }
    } catch { /* fall through to default */ }
    return fallback;
  }
  if (key === "availability_start" || key === "availability_end") {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : fallback;
  }
  return text;
}

export function sanitizeBackupSettings(rows) {
  const byKey = new Map();
  for (const row of rows) {
    if (!isPlainObject(row) || typeof row.key !== "string" || !row.key.trim()) {
      throw new Error("A settings row in the backup is missing its key. The backup may be corrupt.");
    }
    if (row.value !== null && typeof row.value === "object") {
      throw new Error(`The ${row.key} setting in the backup is not a plain value. The backup may be corrupt.`);
    }
    byKey.set(row.key, { ...row, value: sanitizeSettingValue(row.key, row.value) });
  }
  if (!byKey.has("onboarding_complete")) {
    byKey.set("onboarding_complete", { key: "onboarding_complete", value: SETTINGS_DEFAULTS.onboarding_complete });
  }
  return [...byKey.values()];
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

  tables.settings = sanitizeBackupSettings(tables.settings);

  return { ...backup, tables };
}
