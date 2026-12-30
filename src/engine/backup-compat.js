/** Plain-backup import cap (bytes), mirrored in Rust restore_backup
 *  (MAX_BACKUP_BYTES) and aligned with the encrypted plaintext cap. */
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

export function assertBackupFileSize(size) {
  if (!Number.isFinite(size) || size < 0) {
    throw new Error("That backup file could not be read.");
  }
  if (size > MAX_BACKUP_BYTES) {
    throw new Error("That backup file is larger than 64 MB, so it cannot be a StudyFlow backup. Restore was not attempted.");
  }
}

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
  theme: "deep-tide",
  daily_goal_minutes: "180",
  preferred_session_minutes: "45",
  short_break_minutes: "10",
  long_break_minutes: "20",
  available_days: "[1,2,3,4,5,6]",
  availability_start: "16:00",
  availability_end: "22:00",
  onboarding_complete: "false",
  display_name: "",
  profile_avatar: "",
  language: "en",
};
const NUMERIC_SETTINGS = ["daily_goal_minutes", "preferred_session_minutes", "short_break_minutes", "long_break_minutes"];

function sanitizeSettingValue(key, value) {
  const fallback = SETTINGS_DEFAULTS[key];
  if (fallback === undefined) return value;
  const text = typeof value === "string" ? value : value == null ? "" : String(value);
  if (key === "onboarding_complete") return text === "true" || text === "false" ? text : fallback;
  if (key === "theme") return ["deep-tide","vampire","fjord","paper","glacier","charcoal","ink","sage","espresso","obsidian","carbon","storm","dark","light"].includes(text) ? text : fallback;
  if (key === "language") return text === "ar" ? "ar" : "en";
  if (key === "display_name") return text.replace(/\s+/g, " ").trim().slice(0, 60);
  // Avatar rides in backups only as the small resized data URL the app
  // itself writes (see engine/profile-avatar.js); anything else is dropped.
  if (key === "profile_avatar") return text.length <= 200000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(text) ? text : fallback;
  if (NUMERIC_SETTINGS.includes(key)) {
    const number = Number(text);
    // Whole minutes only: every settings control writes integers, and a
    // fractional value would produce fractional-minute plan blocks.
    return Number.isInteger(number) && number > 0 && number <= 24 * 60 ? String(number) : fallback;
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
  // The availability window is a pair: individually valid clocks with
  // start >= end (including against the default for a missing side)
  // would leave the planner with no usable window at all. Repair the
  // pair to the migration defaults instead of restoring a dead planner.
  const start = byKey.get("availability_start")?.value ?? SETTINGS_DEFAULTS.availability_start;
  const end = byKey.get("availability_end")?.value ?? SETTINGS_DEFAULTS.availability_end;
  if (!(start < end)) {
    byKey.set("availability_start", { ...(byKey.get("availability_start") || { key: "availability_start" }), value: SETTINGS_DEFAULTS.availability_start });
    byKey.set("availability_end", { ...(byKey.get("availability_end") || { key: "availability_end" }), value: SETTINGS_DEFAULTS.availability_end });
  }
  return [...byKey.values()];
}

// Columns the app does arithmetic on. SQLite type affinity would happily
// store text like "abc" in an INTEGER column, after which the scheduler
// and statistics silently treat the row as zero/unschedulable. A backup
// row carrying a non-numeric value in one of these columns is corrupt
// and must be rejected before anything is committed. Numeric strings
// and booleans are accepted: affinity/Rust convert them losslessly.
export const BACKUP_NUMERIC_COLUMNS = {
  subjects: ["archived"],
  tasks: ["estimate_minutes", "actual_minutes", "locked"],
  subtasks: ["completed", "sort_order"],
  lectures: ["weekday"],
  exams: ["difficulty", "importance", "preparation_minutes"],
  exam_topics: ["estimate_minutes", "difficulty", "importance", "completed"],
  calendar_events: ["locked"],
  planned_blocks: ["locked"],
  focus_sessions: ["target_minutes", "elapsed_seconds"],
  habits: ["target_per_week", "active"],
  habit_logs: ["completed"],
};

function assertNumericColumns(tables) {
  for (const [table, columns] of Object.entries(BACKUP_NUMERIC_COLUMNS)) {
    const rows = tables[table];
    if (!Array.isArray(rows)) continue;
    rows.forEach((row, index) => {
      for (const column of columns) {
        if (!Object.hasOwn(row, column)) continue;
        const value = row[column];
        if (value === null || typeof value === "boolean") continue;
        const number = typeof value === "number" ? value
          : typeof value === "string" && value.trim() !== "" ? Number(value)
          : NaN;
        if (!Number.isFinite(number)) {
          throw new Error(`Backup table ${table} row ${index} has a non-numeric ${column} value. The backup may be corrupt.`);
        }
      }
    });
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

  assertNumericColumns(tables);
  tables.settings = sanitizeBackupSettings(tables.settings);

  return { ...backup, tables };
}

// Encrypted backups (Settings -> Workspace data) wrap the plain version-1
// backup above in an AES-256-GCM + Argon2id envelope created by the Rust
// `encrypt_backup` command. Detection is deliberately shallow and
// version-agnostic: anything claiming to be a StudyFlow encrypted backup
// is routed to the Rust decryptor, which validates the header, KDF
// parameters, and authentication tag strictly. Plain backups never match,
// so they keep importing exactly as before.
export const ENCRYPTED_BACKUP_FORMAT = "encrypted-backup";

export function isEncryptedBackup(value) {
  return (
    isPlainObject(value) &&
    value.application === "StudyFlow" &&
    value.format === ENCRYPTED_BACKUP_FORMAT
  );
}
