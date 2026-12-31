mod connections;
mod encrypted_backup;
mod focus_notification;
mod media_notification;
mod youtube_import;

use rusqlite::{params_from_iter, types::Value as SqlValue, Connection};
use serde::Deserialize;
use serde_json::Value;
use std::fs;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_sql::{Migration, MigrationKind};

/// Theme ids the frontend can store in settings.theme: the 12 gallery
/// themes (src/engine/themes.js) plus the legacy dark/light aliases older
/// backups carry. Restore must accept every value the app itself writes,
/// or its own backups are rejected.
const VALID_THEMES: [&str; 14] = [
    "deep-tide", "vampire", "fjord", "paper", "glacier", "charcoal",
    "ink", "sage", "espresso", "obsidian", "carbon", "storm",
    "dark", "light",
];

/// Plain-backup import cap, mirrored in the UI (engine/backup-compat.js
/// MAX_BACKUP_BYTES) and aligned with the encrypted envelope's plaintext
/// cap. A real workspace backup is far smaller; anything bigger is not a
/// StudyFlow backup and must not be parsed/restored.
pub(crate) const MAX_BACKUP_BYTES: usize = 64 * 1024 * 1024;

fn json_to_sql(value: &Value) -> Result<SqlValue, String> {
    Ok(match value {
        Value::Null => SqlValue::Null,
        Value::Bool(value) => SqlValue::Integer(if *value { 1 } else { 0 }),
        Value::Number(value) => {
            if let Some(integer) = value.as_i64() { SqlValue::Integer(integer) }
            else if let Some(float) = value.as_f64() { SqlValue::Real(float) }
            else { SqlValue::Text(value.to_string()) }
        }
        Value::String(value) => SqlValue::Text(value.clone()),
        // A real backup row only holds scalar database values. A nested array
        // or object means the file is corrupt or hand-edited; refuse it instead
        // of silently storing its JSON text in a column.
        Value::Array(_) | Value::Object(_) => {
            return Err("Nested JSON values cannot be restored into a database column.".into());
        }
    })
}


// Custom commands are reachable from every webview, so each one checks the
// calling window's label. The main window owns the database, the plan, the
// focus save, and the mini-window toggle; the
// mini windows only get what they render with. Capabilities are also split
// per window (capabilities/default.json = main, mini.json = minis, no SQL),
// but label checks hold even if a capability is loosened later.
pub(crate) fn main_window_only(label: &str) -> bool { label == "main" }
fn mini_timer_read_allowed(label: &str) -> bool { matches!(label, "main" | "mini-timer") }
fn mini_timer_toggle_allowed(label: &str) -> bool { label == "mini-timer" }
fn close_mini_allowed(caller: &str, target: &str) -> bool {
    matches!(target, "mini-timer" | "mini-translator") && (caller == "main" || caller == target)
}
fn require_main(window: &tauri::WebviewWindow) -> Result<(), String> {
    if main_window_only(window.label()) { Ok(()) } else { Err("Not available in this window.".into()) }
}

#[derive(Deserialize)]
struct PlanBlockInput {
    id: String,
    title: String,
    block_type: String,
    task_id: Option<String>,
    exam_topic_id: Option<String>,
    // Identity of a virtual general-preparation topic (no database row).
    // Accepted so the planner can track that work, never persisted: the
    // saved block keeps exam_topic_id NULL.
    #[serde(default)]
    virtual_exam_topic_id: Option<String>,
    subject_id: Option<String>,
    starts_at: String,
    ends_at: String,
    locked: i64,
    source: String,
}

/// Applies a generated plan in one transaction.
///
/// Only unlocked, still-planned, not-currently-running generated blocks
/// are ever deleted: completed/cancelled generated blocks are history,
/// and a running block is a session in progress. When the caller names
/// the blocks to replace (missed-work replan), a named block that still
/// exists but is no longer deletable (locked, completed, or running
/// since the preview) aborts the whole apply instead of inserting a
/// duplicate next to it; a named block that is already gone is fine.
fn apply_generated_plan_in(
    connection: &mut Connection,
    start_date: &str,
    end_date: &str,
    proposals: &[PlanBlockInput],
    replace_block_ids: Option<&[String]>,
    now_local: &str,
) -> Result<(), String> {
    let valid_shape = |value: &str| value.len() == 10 && value.chars().all(|c| c.is_ascii_digit() || c == '-');
    if !valid_shape(start_date) || !valid_shape(end_date) || start_date > end_date {
        return Err("The planning date range is invalid.".into());
    }
    if proposals.len() > 1000 {
        return Err("The proposed plan contains too many blocks.".into());
    }
    let dates_are_real: i64 = connection.query_row(
        "SELECT CASE WHEN date(?1)=?1 AND date(?2)=?2 THEN 1 ELSE 0 END",
        rusqlite::params![start_date, end_date],
        |row| row.get(0),
    ).map_err(|e| e.to_string())?;
    if dates_are_real != 1 {
        return Err("The planning date range contains an invalid calendar date.".into());
    }

    let transaction = connection.transaction().map_err(|e| e.to_string())?;
    if let Some(ids) = replace_block_ids {
        if ids.len() > 1000 {
            return Err("The replan contains too many existing blocks to replace.".into());
        }
        for block_id in ids {
            let exists: i64 = transaction.query_row(
                "SELECT COUNT(*) FROM planned_blocks WHERE id=?1",
                rusqlite::params![block_id],
                |row| row.get(0),
            ).map_err(|e| e.to_string())?;
            if exists == 0 { continue; }
            let deleted = transaction.execute(
                "DELETE FROM planned_blocks WHERE id=?1 AND source='generated' AND locked=0 AND status='planned' AND NOT (datetime(starts_at,'localtime') <= datetime(?4) AND datetime(ends_at,'localtime') > datetime(?4)) AND date(starts_at,'localtime') BETWEEN date(?2) AND date(?3)",
                rusqlite::params![block_id, start_date, end_date, now_local],
            ).map_err(|e| e.to_string())?;
            if deleted == 0 {
                return Err("A block in this plan changed since the preview was generated (it may be locked, completed, or running now). Generate a fresh preview before applying.".into());
            }
        }
    } else {
        transaction.execute(
            "DELETE FROM planned_blocks WHERE source='generated' AND locked=0 AND status='planned' AND NOT (datetime(starts_at,'localtime') <= datetime(?3) AND datetime(ends_at,'localtime') > datetime(?3)) AND date(starts_at,'localtime') BETWEEN date(?1) AND date(?2)",
            rusqlite::params![start_date, end_date, now_local],
        ).map_err(|e| e.to_string())?;
    }

    for block in proposals {
        if block.title.trim().is_empty()
            || !matches!(block.block_type.as_str(), "study" | "break")
            || block.source != "generated"
            || !matches!(block.locked, 0 | 1)
            || (block.exam_topic_id.is_some() && block.virtual_exam_topic_id.is_some())
        {
            return Err("A proposed study block is invalid.".into());
        }
        // Compare as instants, not strings, so timezone offsets in a
        // hand-built proposal cannot smuggle in a backwards range. An
        // end exactly at local midnight after the last day still belongs
        // to that last day.
        let block_is_valid: i64 = transaction.query_row(
            "SELECT CASE WHEN datetime(?1) IS NOT NULL AND datetime(?4) IS NOT NULL AND datetime(?4) > datetime(?1) AND date(?1,'localtime') BETWEEN date(?2) AND date(?3) AND (date(?4,'localtime') BETWEEN date(?2) AND date(?3) OR (date(?4,'localtime') = date(?3,'+1 day') AND time(?4,'localtime') = '00:00:00')) THEN 1 ELSE 0 END",
            rusqlite::params![block.starts_at, start_date, end_date, block.ends_at],
            |row| row.get(0),
        ).map_err(|e| e.to_string())?;
        if block_is_valid != 1 {
            return Err("A proposed study block has an invalid time range or falls outside the selected planning range.".into());
        }
        transaction.execute(
            "INSERT INTO planned_blocks(id,title,block_type,task_id,exam_topic_id,subject_id,starts_at,ends_at,status,locked,source) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,'planned',?9,?10)",
            rusqlite::params![block.id,block.title,block.block_type,block.task_id,block.exam_topic_id,block.subject_id,block.starts_at,block.ends_at,block.locked,block.source],
        ).map_err(|e| format!("Could not apply the proposed plan: {e}"))?;
    }

    transaction.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn apply_generated_plan(app: AppHandle, window: tauri::WebviewWindow, start_date: String, end_date: String, proposals: Vec<PlanBlockInput>, replace_block_ids: Option<Vec<String>>) -> Result<(), String> {
    require_main(&window)?;
    let data_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let mut connection = Connection::open(data_dir.join("studyflow.db")).map_err(|e| e.to_string())?;
    connection.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
    connection.pragma_update(None, "busy_timeout", 5000).map_err(|e| e.to_string())?;
    let now_local: String = connection.query_row(
        "SELECT datetime('now','localtime')",
        [],
        |row| row.get(0),
    ).map_err(|e| e.to_string())?;
    apply_generated_plan_in(&mut connection, &start_date, &end_date, &proposals, replace_block_ids.as_deref(), &now_local)
}

struct FocusSessionInput {
    id: String,
    task_id: Option<String>,
    subject_id: Option<String>,
    mode: String,
    target_minutes: i64,
    started_at: String,
    ended_at: Option<String>,
    elapsed_seconds: i64,
    status: String,
    notes: String,
}

/// Saves one focus session and, for a completed focus (non-break) session tied
/// to a task, credits the task's actual_minutes in the same transaction.
/// Returns true when the session was inserted, false when a session with this
/// id already existed (a retry), in which case the task is not credited again.
fn save_focus_session_in(connection: &mut Connection, input: &FocusSessionInput) -> Result<bool, String> {
    if input.id.trim().is_empty() {
        return Err("The focus session is missing its id.".into());
    }
    if input.started_at.trim().is_empty() {
        return Err("The focus session is missing its start time.".into());
    }
    if input.elapsed_seconds < 0 {
        return Err("The focus session elapsed time cannot be negative.".into());
    }
    if !(0..=7 * 24 * 60).contains(&input.target_minutes) {
        return Err("The focus session target is out of range.".into());
    }
    if !matches!(input.mode.as_str(), "pomodoro" | "deep" | "flowtime" | "short" | "long") {
        return Err(format!("Unknown focus session mode: {}.", input.mode));
    }
    if !matches!(input.status.as_str(), "completed" | "cancelled" | "discarded" | "paused" | "incomplete") {
        return Err(format!("Unknown focus session status: {}.", input.status));
    }
    // Treat blank optional ids/timestamps as absent so they cannot trip the
    // foreign keys or store a meaningless empty end time.
    let task_id = input.task_id.as_deref().map(str::trim).filter(|value| !value.is_empty());
    let subject_id = input.subject_id.as_deref().map(str::trim).filter(|value| !value.is_empty());
    let ended_at = input.ended_at.as_deref().map(str::trim).filter(|value| !value.is_empty());

    // Timestamps must be real instants in order: statistics group by
    // date(started_at), so a garbage start time would insert a session
    // that is credited to the task but invisible to every total.
    let timestamps_valid: i64 = connection.query_row(
        "SELECT CASE WHEN datetime(?1) IS NOT NULL AND (?2 IS NULL OR (datetime(?2) IS NOT NULL AND datetime(?2) >= datetime(?1))) THEN 1 ELSE 0 END",
        rusqlite::params![input.started_at, ended_at],
        |row| row.get(0),
    ).map_err(|e| e.to_string())?;
    if timestamps_valid != 1 {
        return Err("The focus session timestamps are invalid.".into());
    }

    let transaction = connection.transaction().map_err(|e| e.to_string())?;
    // INSERT OR IGNORE makes retries idempotent on the session id. It does not
    // suppress foreign-key violations, so an unknown task/subject id still
    // errors here and rolls the whole save back.
    let inserted = transaction.execute(
        "INSERT OR IGNORE INTO focus_sessions(id,task_id,subject_id,mode,target_minutes,started_at,ended_at,elapsed_seconds,status,notes) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        rusqlite::params![input.id, task_id, subject_id, input.mode, input.target_minutes, input.started_at, ended_at, input.elapsed_seconds, input.status, input.notes],
    ).map_err(|e| format!("Could not save the focus session: {e}"))?;

    if inserted == 1
        && input.elapsed_seconds > 0
        && input.status == "completed"
        && matches!(input.mode.as_str(), "pomodoro" | "deep" | "flowtime")
    {
        if let Some(task_id) = task_id {
            // Round half up to whole minutes, matching Math.round(elapsed/60)
            // from the previous frontend implementation. Written without
            // an addition that could overflow on an absurd elapsed value.
            let minutes = input.elapsed_seconds / 60 + i64::from(input.elapsed_seconds % 60 >= 30);
            transaction.execute(
                "UPDATE tasks SET actual_minutes=actual_minutes+?1, updated_at=CURRENT_TIMESTAMP WHERE id=?2",
                rusqlite::params![minutes, task_id],
            ).map_err(|e| e.to_string())?;
        }
    }

    transaction.commit().map_err(|e| e.to_string())?;
    Ok(inserted == 1)
}

#[tauri::command]
fn save_focus_session(app: AppHandle, window: tauri::WebviewWindow, id: String, task_id: Option<String>, subject_id: Option<String>, mode: String, target_minutes: i64, started_at: String, ended_at: Option<String>, elapsed_seconds: i64, status: String, notes: String) -> Result<bool, String> {
    require_main(&window)?;
    let data_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let mut connection = Connection::open(data_dir.join("studyflow.db")).map_err(|e| e.to_string())?;
    connection.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
    connection.pragma_update(None, "busy_timeout", 5000).map_err(|e| e.to_string())?;

    save_focus_session_in(&mut connection, &FocusSessionInput {
        id, task_id, subject_id, mode, target_minutes, started_at, ended_at, elapsed_seconds, status, notes,
    })
}

/// Validates one backup row and converts its recognized columns to SQL values.
/// Unknown extra columns are ignored for forward compatibility, but a row with
/// no recognized columns at all, or a nested array/object value in a recognized
/// column, means the backup is corrupt and must abort the whole restore.
fn validated_restore_row<'a>(table: &str, allowed_columns: &[&'a str], record: &Value) -> Result<Vec<(&'a str, SqlValue)>, String> {
    let object = record.as_object().ok_or_else(|| format!("An invalid row was found in {table}."))?;
    let selected: Vec<&str> = allowed_columns.iter().copied().filter(|column| object.contains_key(*column)).collect();
    if selected.is_empty() {
        return Err(format!("A row in {table} contains no recognized columns. The backup may be corrupt or from an incompatible version of StudyFlow."));
    }
    let mut row = Vec::with_capacity(selected.len());
    for column in selected {
        let value = json_to_sql(&object[column])
            .map_err(|_| format!("The {column} value in a {table} row is not a plain value. The backup may be corrupt."))?;
        row.push((column, value));
    }
    Ok(row)
}

/// Semantic settings validation, run before the database is opened so a
/// corrupt backup can never commit and then brick the next boot
/// (getSettings parses available_days, initializeDatabase requires
/// onboarding_complete). The frontend sanitizes/defaults these values
/// first; this is the defense-in-depth check for direct invokes.
fn validate_backup_settings(tables: &serde_json::Map<String, Value>) -> Result<(), String> {
    let rows = tables.get("settings").and_then(Value::as_array)
        .ok_or("The backup is missing the settings table.")?;
    let mut seen_onboarding = false;
    let mut availability_start: Option<String> = None;
    let mut availability_end: Option<String> = None;
    for row in rows {
        let object = row.as_object().ok_or("An invalid row was found in settings.")?;
        let key = object.get("key").and_then(Value::as_str)
            .filter(|key| !key.trim().is_empty())
            .ok_or("A settings row in the backup is missing its key.")?;
        let value = object.get("value").and_then(Value::as_str)
            .ok_or_else(|| format!("The {key} setting in the backup is not a plain text value."))?;
        match key {
            "onboarding_complete" => {
                seen_onboarding = true;
                if !matches!(value, "true" | "false") {
                    return Err("The onboarding_complete setting in the backup is invalid.".into());
                }
            }
            "available_days" => {
                let days: Vec<Value> = serde_json::from_str(value)
                    .map_err(|_| "The available_days setting in the backup is not a valid day list.".to_string())?;
                if !days.iter().all(|day| day.as_i64().is_some_and(|day| (0..=6).contains(&day))) {
                    return Err("The available_days setting in the backup contains an invalid day.".into());
                }
            }
            "daily_goal_minutes" | "preferred_session_minutes" | "short_break_minutes" | "long_break_minutes" => {
                let number: f64 = value.parse()
                    .map_err(|_| format!("The {key} setting in the backup is not a number."))?;
                if !number.is_finite() || number.fract() != 0.0 || number <= 0.0 || number > 24.0 * 60.0 {
                    return Err(format!("The {key} setting in the backup is out of range."));
                }
            }
            "theme" => {
                if !VALID_THEMES.contains(&value) {
                    return Err("The theme setting in the backup is invalid.".into());
                }
            }
            "availability_start" | "availability_end" => {
                let valid_clock = value.len() == 5
                    && value.as_bytes().get(2) == Some(&b':')
                    && value[..2].parse::<u32>().is_ok_and(|hour| hour <= 23)
                    && value[3..].parse::<u32>().is_ok_and(|minute| minute <= 59);
                if !valid_clock {
                    return Err(format!("The {key} setting in the backup is not a valid time."));
                }
                if key == "availability_start" { availability_start = Some(value.to_string()); }
                else { availability_end = Some(value.to_string()); }
            }
            _ => {}
        }
    }
    if !seen_onboarding {
        return Err("The backup is missing the onboarding_complete setting.".into());
    }
    // The window is a pair, judged against the defaults getSettings uses
    // for a missing side: start >= end leaves the planner no usable time.
    let start = availability_start.as_deref().unwrap_or("16:00");
    let end = availability_end.as_deref().unwrap_or("22:00");
    if start >= end {
        return Err("The availability window in the backup is invalid (start must be before end).".into());
    }
    Ok(())
}

/// Restore core, split from the Tauri command (same pattern as
/// `save_focus_session_in`) so regression tests can drive the exact
/// production validation + transaction against an in-memory database:
/// export -> delete/mutate -> restore -> compare, and invalid backups
/// leaving the workspace byte-for-byte unchanged. Validation that can
/// fail cheaply runs before the transaction opens; anything that fails
/// inside it (row shape, foreign keys, duplicate keys) drops the
/// transaction uncommitted, which rolls every DELETE/INSERT back.
fn restore_backup_into(connection: &mut Connection, backup_json: &str) -> Result<(), String> {
    if backup_json.len() > MAX_BACKUP_BYTES {
        return Err("That backup file is larger than 64 MB, so it cannot be a StudyFlow backup. Restore was not attempted.".into());
    }
    let backup: Value = serde_json::from_str(&backup_json).map_err(|_| "The selected file is not valid JSON.".to_string())?;
    if backup.get("application").and_then(Value::as_str) != Some("StudyFlow")
        || backup.get("formatVersion").and_then(Value::as_i64) != Some(1) {
        return Err("Unsupported backup format. Choose a StudyFlow backup created by this application.".into());
    }
    let tables = backup.get("tables").and_then(Value::as_object).ok_or("The backup does not contain database tables.")?;

    let table_columns: Vec<(&str, Vec<&str>)> = vec![
        ("subjects", vec!["id","name","code","color","instructor","semester","description","archived","created_at","updated_at"]),
        ("tasks", vec!["id","title","description","subject_id","category","priority","status","due_at","start_at","estimate_minutes","actual_minutes","locked","notes","created_at","completed_at","updated_at"]),
        ("task_resume_points", vec!["task_id","note","updated_at"]),
        ("brain_dump_items", vec!["id","content","state","created_task_id","created_at","updated_at"]),
        ("subtasks", vec!["id","task_id","title","completed","sort_order","created_at"]),
        ("lectures", vec!["id","subject_id","title","weekday","start_time","end_time","location","cycle","created_at"]),
        ("exams", vec!["id","subject_id","title","starts_at","difficulty","importance","preparation_minutes","notes","created_at","updated_at"]),
        ("exam_topics", vec!["id","exam_id","title","estimate_minutes","difficulty","importance","completed","notes"]),
        ("calendar_events", vec!["id","title","event_type","starts_at","ends_at","subject_id","notes","locked","created_at"]),
        ("planned_blocks", vec!["id","title","block_type","task_id","exam_topic_id","subject_id","starts_at","ends_at","status","locked","source","created_at"]),
        ("focus_sessions", vec!["id","task_id","subject_id","mode","target_minutes","started_at","ended_at","elapsed_seconds","status","notes"]),
        ("habits", vec!["id","title","frequency","target_per_week","active","created_at"]),
        ("habit_logs", vec!["id","habit_id","log_date","completed"]),
        ("study_day_markers", vec!["date","day_type","note","created_at","updated_at"]),
        ("settings", vec!["key","value","updated_at"]),
    ];

    let optional_tables = ["task_resume_points", "brain_dump_items", "study_day_markers"];
    for (table, _) in &table_columns {
        if optional_tables.contains(table) && tables.get(*table).is_none() {
            continue;
        }
        if !tables.get(*table).and_then(Value::as_array).is_some() {
            return Err(format!("The backup is missing the {table} table."));
        }
    }

    validate_backup_settings(tables)?;

    let transaction = connection.transaction().map_err(|e| e.to_string())?;

    for table in ["study_day_markers","brain_dump_items","task_resume_points","habit_logs","habits","focus_sessions","planned_blocks","calendar_events","exam_topics","exams","lectures","subtasks","tasks","subjects","settings"] {
        transaction.execute(&format!("DELETE FROM {table}"), []).map_err(|e| e.to_string())?;
    }

    for (table, allowed_columns) in &table_columns {
        let Some(records) = tables.get(*table).and_then(Value::as_array) else {
            if optional_tables.contains(table) { continue; }
            return Err(format!("The backup is missing the {table} table."));
        };
        for record in records {
            let row = validated_restore_row(table, allowed_columns, record)?;
            let columns = row.iter().map(|(column, _)| *column).collect::<Vec<_>>().join(",");
            let placeholders = vec!["?"; row.len()].join(",");
            let sql = format!("INSERT INTO {table} ({columns}) VALUES ({placeholders})");
            let values: Vec<SqlValue> = row.into_iter().map(|(_, value)| value).collect();
            transaction.execute(&sql, params_from_iter(values.iter())).map_err(|e| format!("Could not restore {table}: {e}"))?;
        }
    }

    transaction.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn restore_backup(app: AppHandle, window: tauri::WebviewWindow, backup_json: String) -> Result<(), String> {
    require_main(&window)?;
    let data_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let db_path = data_dir.join("studyflow.db");
    let mut connection = Connection::open(db_path).map_err(|e| e.to_string())?;
    connection.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
    connection.pragma_update(None, "busy_timeout", 5000).map_err(|e| e.to_string())?;
    restore_backup_into(&mut connection, &backup_json)
}


// --- Native mini windows (desktop picture-in-picture) ----------------------
// Two separate always-on-top windows (circular timer + translator) so they
// stay visible when the main StudyFlow window is minimized. Android has no
// equivalent without a special overlay permission, so the frontend falls
// back to in-app panels there (toggle returns an error on mobile). The
// translator needs no shared state; only the timer snapshot is shared.
#[derive(Default)]
struct MiniShared {
    timer: String,
}

#[tauri::command]
fn set_mini_timer_state(app: AppHandle, window: tauri::WebviewWindow, state: State<'_, Mutex<MiniShared>>, payload: String) -> Result<(), String> {
    require_main(&window)?;
    if payload.len() > 4096 {
        return Err("Timer state payload is too large.".into());
    }
    if let Ok(mut shared) = state.lock() {
        shared.timer = payload.clone();
    }
    // Targeted at the mini-timer only, never broadcast to other windows.
    let _ = app.emit_to(tauri::EventTarget::window("mini-timer"), "mini-timer-state", payload);
    Ok(())
}

#[tauri::command]
fn get_mini_timer_state(window: tauri::WebviewWindow, state: State<'_, Mutex<MiniShared>>) -> Result<String, String> {
    if !mini_timer_read_allowed(window.label()) {
        return Err("Not available in this window.".into());
    }
    Ok(state.lock().map(|shared| shared.timer.clone()).unwrap_or_default())
}

/// Pause/play pressed in the circular mini timer: forward the tap (with
/// its instant, so elapsed time is settled as of the tap) to the main
/// window, which owns the session state. The mini window gains no
/// database or session access of its own.
#[tauri::command]
fn toggle_mini_timer_pause(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    if !mini_timer_toggle_allowed(window.label()) {
        return Err("Not available in this window.".into());
    }
    let at_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    app.emit_to(tauri::EventTarget::window("main"), "mini-timer-toggle-pause", at_ms)
        .map_err(|e| e.to_string())
}

#[cfg(desktop)]
fn build_mini_window(app: &AppHandle, label: &str) -> Result<(), String> {
    // Default size/position only: the mini window itself restores the
    // user's persisted size/position from localStorage on load and
    // enforces the same bounds (src/engine/mini-widgets.js).
    let (route, title, width, height, x, y, min_w, min_h, max_w, max_h) = if label == "mini-timer" {
        ("index.html?mini=timer", "StudyFlow timer", 204.0, 204.0, 24.0, 24.0, 140.0, 140.0, 420.0, 420.0)
    } else {
        ("index.html?mini=translator", "StudyFlow translator", 330.0, 320.0, 24.0, 244.0, 260.0, 240.0, 640.0, 720.0)
    };
    tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App(route.into()))
        .title(title)
        .inner_size(width, height)
        .position(x, y)
        .decorations(false)
        // Transparent + no native shadow: the timer renders as a pure
        // circle (and the translator keeps clean rounded corners) with
        // no square window backdrop or square shadow outline on Windows.
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .min_inner_size(min_w, min_h)
        .max_inner_size(max_w, max_h)
        .focused(false)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Opens both mini windows (reopening whichever was closed); pressing again
/// while both are open closes both. Returns true when they are now open.
/// Async because building a window from a synchronous command can deadlock
/// on Windows.
#[tauri::command]
async fn toggle_mini_windows(app: AppHandle, window: tauri::WebviewWindow) -> Result<bool, String> {
    require_main(&window)?;
    #[cfg(mobile)]
    {
        let _ = app;
        Err("Native mini windows are desktop-only.".into())
    }
    #[cfg(desktop)]
    {
        let timer = app.get_webview_window("mini-timer");
        let translator = app.get_webview_window("mini-translator");
        if timer.is_some() && translator.is_some() {
            if let Some(window) = timer { let _ = window.close(); }
            if let Some(window) = translator { let _ = window.close(); }
            return Ok(false);
        }
        if timer.is_none() {
            build_mini_window(&app, "mini-timer")?;
        }
        if translator.is_none() {
            build_mini_window(&app, "mini-translator")?;
        }
        Ok(true)
    }
}

#[tauri::command]
fn close_mini_window(app: AppHandle, window: tauri::WebviewWindow, label: String) -> Result<(), String> {
    // A mini window may close itself; only main may close the other one.
    if !close_mini_allowed(window.label(), &label) {
        return Err("Not available in this window.".into());
    }
    if let Some(window) = app.get_webview_window(&label) {
        window.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}


// Automatic rotating backups: the frontend sends the exported workspace
// JSON; Rust writes it atomically (temp file + rename) into backups/
// under the app data folder and keeps the newest seven. These protect
// against bad restores and bugs only — uninstall deletes them, so they
// never replace a manual export outside the app.
const AUTO_BACKUP_KEEP: usize = 7;

fn write_auto_backup_in(dir: &std::path::Path, backup_json: &str, stamp: &str) -> Result<String, String> {
    // Validate before touching disk: a corrupt payload must never evict
    // a good backup through rotation.
    let parsed: Value = serde_json::from_str(backup_json)
        .map_err(|e| format!("Automatic backup was not valid JSON: {e}"))?;
    if parsed.get("application").and_then(Value::as_str) != Some("StudyFlow") {
        return Err("Automatic backup payload is not a StudyFlow workspace.".into());
    }
    fs::create_dir_all(dir).map_err(|e| format!("Could not create the backups folder: {e}"))?;
    let file_name = format!("StudyFlow-auto-backup-{stamp}.json");
    let target = dir.join(&file_name);
    let temp = dir.join(format!(".{file_name}.tmp"));
    fs::write(&temp, backup_json).map_err(|e| format!("Could not write the automatic backup: {e}"))?;
    fs::rename(&temp, &target).map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("Could not finish the automatic backup: {e}")
    })?;
    // Rotate: newest first by file name (the stamp sorts chronologically).
    let mut backups: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("Could not list automatic backups: {e}"))?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with("StudyFlow-auto-backup-") && name.ends_with(".json"))
        .collect();
    backups.sort();
    backups.reverse();
    for stale in backups.iter().skip(AUTO_BACKUP_KEEP) {
        let _ = fs::remove_file(dir.join(stale));
    }
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
fn write_auto_backup(app: AppHandle, window: tauri::WebviewWindow, backup_json: String) -> Result<String, String> {
    require_main(&window)?;
    let dir = app.path().app_data_dir()
        .map_err(|e| format!("Could not find the app data folder: {e}"))?
        .join("backups");
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs().to_string())
        .unwrap_or_else(|_| "0".into());
    write_auto_backup_in(&dir, &backup_json, &stamp)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "initial_studyflow_schema",
            sql: include_str!("../migrations/001_initial.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "link_planned_blocks_to_exam_topics",
            sql: include_str!("../migrations/002_exam_topic_blocks.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "add_resume_points_and_brain_dump",
            sql: include_str!("../migrations/003_resume_points_brain_dump.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "add_planned_rest_and_exception_days",
            sql: include_str!("../migrations/004_study_day_markers.sql"),
            kind: MigrationKind::Up,
        },
    ];

    let builder = tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:studyflow.db", migrations)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init());
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build()).plugin(tauri_plugin_process::init());
    // Android only: foreground service owning the focus-timer + media
    // shade notifications (background Pause/Resume/Finish/Cancel and
    // media controls). The plugin is not linked on desktop, and no
    // frontend capability is granted for it — Rust commands in
    // focus_notification.rs / media_notification.rs drive it.
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_studyflow_service::init());
    builder
        .manage(Mutex::new(MiniShared::default()))
        .manage(focus_notification::PendingFocusActions::default())
        .manage(media_notification::PendingMediaActions::default())
        .manage(youtube_import::YoutubeImportState::default())
        .setup(|app| {
            // Registers the single background-action listener routing
            // focus + media shade actions to their pending queues.
            focus_notification::setup(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the main window must not leave always-on-top minis
            // behind. Destroyed is used so
            // the cleanup also runs when the OS tears the window down.
            if window.label() == "main"
                && matches!(event, tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed)
            {
                if let Ok(mut shared) = window.state::<Mutex<MiniShared>>().lock() {
                    shared.timer.clear();
                }
                for label in ["mini-timer", "mini-translator"] {
                    if let Some(mini) = window.app_handle().get_webview_window(label) {
                        let _ = mini.close();
                    }
                }
            }
            // Keep the main window's toggle state honest when a mini is
            // closed from its own close button.
            if matches!(window.label(), "mini-timer" | "mini-translator")
                && matches!(event, tauri::WindowEvent::Destroyed)
            {
                let _ = window.app_handle().emit_to(
                    tauri::EventTarget::window("main"),
                    "mini-window-closed",
                    window.label().to_string(),
                );
            }
        })
        .invoke_handler(tauri::generate_handler![
            restore_backup,
            write_auto_backup,
            encrypted_backup::encrypt_backup,
            encrypted_backup::decrypt_backup,
            apply_generated_plan,
            save_focus_session,
            connections::open_external_url,
            connections::check_connectivity,
            set_mini_timer_state,
            get_mini_timer_state,
            toggle_mini_windows,
            close_mini_window,
            toggle_mini_timer_pause,
            focus_notification::sync_focus_notification,
            focus_notification::take_pending_focus_notification_actions,
            media_notification::sync_media_notification,
            media_notification::take_pending_media_notification_actions,
            youtube_import::youtube_video_metadata,
            youtube_import::import_youtube_audio,
            youtube_import::cancel_youtube_import
        ])
        .run(tauri::generate_context!())
        .expect("error while running StudyFlow");
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Column definitions copied from migrations/001_initial.sql (subjects is
    // reduced to its key, which is all the foreign keys need).
    const SCHEMA: &str = "
        CREATE TABLE subjects (id TEXT PRIMARY KEY NOT NULL);
        CREATE TABLE tasks (
          id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
          category TEXT NOT NULL DEFAULT 'Study',
          priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('critical','high','medium','low')),
          status TEXT NOT NULL DEFAULT 'not_started' CHECK(status IN ('not_started','in_progress','completed','cancelled')),
          due_at TEXT,
          start_at TEXT,
          estimate_minutes INTEGER NOT NULL DEFAULT 45 CHECK(estimate_minutes >= 0),
          actual_minutes INTEGER NOT NULL DEFAULT 0 CHECK(actual_minutes >= 0),
          locked INTEGER NOT NULL DEFAULT 0,
          notes TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          completed_at TEXT,
          updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE focus_sessions (
          id TEXT PRIMARY KEY NOT NULL,
          task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
          subject_id TEXT REFERENCES subjects(id) ON DELETE SET NULL,
          mode TEXT NOT NULL DEFAULT 'pomodoro',
          target_minutes INTEGER NOT NULL DEFAULT 25,
          started_at TEXT NOT NULL,
          ended_at TEXT,
          elapsed_seconds INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'completed',
          notes TEXT NOT NULL DEFAULT ''
        );
        INSERT INTO tasks(id, title, actual_minutes, updated_at)
          VALUES('task-1', 'Study', 10, '2000-01-01 00:00:00');
    ";

    fn test_connection() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection.pragma_update(None, "foreign_keys", "ON").unwrap();
        connection.execute_batch(SCHEMA).unwrap();
        connection
    }

    fn session_input() -> FocusSessionInput {
        FocusSessionInput {
            id: "session-1".into(),
            task_id: Some("task-1".into()),
            subject_id: None,
            mode: "pomodoro".into(),
            target_minutes: 25,
            started_at: "2026-12-25T10:00:00.000Z".into(),
            ended_at: Some("2026-12-25T10:25:00.000Z".into()),
            elapsed_seconds: 25 * 60,
            status: "completed".into(),
            notes: String::new(),
        }
    }

    fn session_count(connection: &Connection) -> i64 {
        connection.query_row("SELECT COUNT(*) FROM focus_sessions", [], |row| row.get(0)).unwrap()
    }

    fn task_actual_minutes(connection: &Connection) -> i64 {
        connection.query_row("SELECT actual_minutes FROM tasks WHERE id='task-1'", [], |row| row.get(0)).unwrap()
    }

    fn task_updated_at(connection: &Connection) -> String {
        connection.query_row("SELECT updated_at FROM tasks WHERE id='task-1'", [], |row| row.get(0)).unwrap()
    }

    #[test]
    fn insert_and_task_increment_together() {
        let mut connection = test_connection();
        assert!(save_focus_session_in(&mut connection, &session_input()).unwrap());
        assert_eq!(session_count(&connection), 1);
        assert_eq!(task_actual_minutes(&connection), 10 + 25);
        assert_ne!(task_updated_at(&connection), "2000-01-01 00:00:00");

        // 90 seconds rounds half up to 2 minutes, like Math.round(90/60).
        let mut short = session_input();
        short.id = "session-2".into();
        short.elapsed_seconds = 90;
        assert!(save_focus_session_in(&mut connection, &short).unwrap());
        assert_eq!(task_actual_minutes(&connection), 10 + 25 + 2);
    }

    #[test]
    fn duplicate_id_does_not_double_increment() {
        let mut connection = test_connection();
        assert!(save_focus_session_in(&mut connection, &session_input()).unwrap());
        assert!(!save_focus_session_in(&mut connection, &session_input()).unwrap());
        assert_eq!(session_count(&connection), 1);
        assert_eq!(task_actual_minutes(&connection), 10 + 25);
    }

    #[test]
    fn session_without_task_is_saved_without_increment() {
        let mut connection = test_connection();
        let mut input = session_input();
        input.task_id = None;
        assert!(save_focus_session_in(&mut connection, &input).unwrap());
        assert_eq!(session_count(&connection), 1);
        assert_eq!(task_actual_minutes(&connection), 10);
    }

    #[test]
    fn zero_elapsed_does_not_increment() {
        let mut connection = test_connection();
        let mut input = session_input();
        input.elapsed_seconds = 0;
        assert!(save_focus_session_in(&mut connection, &input).unwrap());
        assert_eq!(session_count(&connection), 1);
        assert_eq!(task_actual_minutes(&connection), 10);
        assert_eq!(task_updated_at(&connection), "2000-01-01 00:00:00");
    }

    #[test]
    fn break_mode_does_not_increment() {
        let mut connection = test_connection();
        let mut input = session_input();
        input.mode = "short".into();
        input.elapsed_seconds = 10 * 60;
        assert!(save_focus_session_in(&mut connection, &input).unwrap());
        assert_eq!(session_count(&connection), 1);
        assert_eq!(task_actual_minutes(&connection), 10);
        assert_eq!(task_updated_at(&connection), "2000-01-01 00:00:00");
    }

    #[test]
    fn non_completed_status_does_not_increment() {
        let mut connection = test_connection();
        let mut input = session_input();
        input.status = "discarded".into();
        assert!(save_focus_session_in(&mut connection, &input).unwrap());
        assert_eq!(session_count(&connection), 1);
        assert_eq!(task_actual_minutes(&connection), 10);
    }

    #[test]
    fn bad_task_id_errors_and_rolls_back() {
        let mut connection = test_connection();
        let mut input = session_input();
        input.task_id = Some("no-such-task".into());
        // INSERT OR IGNORE must not swallow the foreign-key violation.
        assert!(save_focus_session_in(&mut connection, &input).is_err());
        assert_eq!(session_count(&connection), 0);
        assert_eq!(task_actual_minutes(&connection), 10);

        // The rolled-back id is free to be saved correctly afterwards.
        assert!(save_focus_session_in(&mut connection, &session_input()).unwrap());
        assert_eq!(session_count(&connection), 1);
        assert_eq!(task_actual_minutes(&connection), 10 + 25);
    }

    #[test]
    fn invalid_input_is_rejected_without_writing() {
        let mut connection = test_connection();
        let mut cases: Vec<FocusSessionInput> = Vec::new();
        let mut empty_id = session_input();
        empty_id.id = "  ".into();
        cases.push(empty_id);
        let mut empty_start = session_input();
        empty_start.started_at = String::new();
        cases.push(empty_start);
        let mut negative_elapsed = session_input();
        negative_elapsed.elapsed_seconds = -1;
        cases.push(negative_elapsed);
        let mut bad_mode = session_input();
        bad_mode.mode = "sprint".into();
        cases.push(bad_mode);
        let mut bad_status = session_input();
        bad_status.status = "done".into();
        cases.push(bad_status);

        for input in &cases {
            assert!(save_focus_session_in(&mut connection, input).is_err());
        }
        assert_eq!(session_count(&connection), 0);
        assert_eq!(task_actual_minutes(&connection), 10);
    }

    // --- apply_generated_plan core ---
    const BLOCKS_SCHEMA: &str = "
        CREATE TABLE planned_blocks (
          id TEXT PRIMARY KEY NOT NULL,
          title TEXT NOT NULL,
          block_type TEXT NOT NULL DEFAULT 'study',
          task_id TEXT,
          exam_topic_id TEXT,
          subject_id TEXT,
          starts_at TEXT NOT NULL,
          ends_at TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'planned',
          locked INTEGER NOT NULL DEFAULT 0,
          source TEXT NOT NULL DEFAULT 'manual'
        );
    ";

    fn blocks_connection() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(BLOCKS_SCHEMA).unwrap();
        connection
    }

    fn insert_block(connection: &Connection, id: &str, status: &str, locked: i64, source: &str, starts: &str, ends: &str) {
        connection.execute(
            "INSERT INTO planned_blocks(id,title,block_type,starts_at,ends_at,status,locked,source) VALUES(?1,'Block','study',?2,?3,?4,?5,?6)",
            rusqlite::params![id, starts, ends, status, locked, source],
        ).unwrap();
    }

    fn proposal(id: &str, starts: &str, ends: &str) -> PlanBlockInput {
        PlanBlockInput {
            id: id.into(),
            title: "Study".into(),
            block_type: "study".into(),
            task_id: None,
            exam_topic_id: None,
            virtual_exam_topic_id: None,
            subject_id: None,
            starts_at: starts.into(),
            ends_at: ends.into(),
            locked: 0,
            source: "generated".into(),
        }
    }

    fn block_ids(connection: &Connection) -> Vec<String> {
        let mut statement = connection.prepare("SELECT id FROM planned_blocks ORDER BY id").unwrap();
        statement.query_map([], |row| row.get(0)).unwrap().map(|row| row.unwrap()).collect()
    }

    #[test]
    fn apply_plan_preserves_completed_and_running_generated_blocks() {
        let mut connection = blocks_connection();
        // now = 2026-12-24 17:00 local. Completed history and the running
        // session survive; the plain planned generated block is replaced.
        insert_block(&connection, "completed", "completed", 0, "generated", "2026-12-24T13:00:00", "2026-12-24T13:45:00");
        insert_block(&connection, "running", "planned", 0, "generated", "2026-12-24T16:30:00", "2026-12-24T17:30:00");
        insert_block(&connection, "planned", "planned", 0, "generated", "2026-12-24T19:00:00", "2026-12-24T19:45:00");
        insert_block(&connection, "manual", "planned", 0, "manual", "2026-12-24T20:00:00", "2026-12-24T20:45:00");
        let proposals = vec![proposal("new-1", "2026-12-24T18:00:00", "2026-12-24T18:45:00")];
        apply_generated_plan_in(&mut connection, "2026-12-24", "2026-12-24", &proposals, None, "2026-12-24 17:00:00").unwrap();
        assert_eq!(block_ids(&connection), vec!["completed", "manual", "new-1", "running"]);
    }

    #[test]
    fn apply_replan_aborts_when_a_named_block_changed_since_preview() {
        let mut connection = blocks_connection();
        insert_block(&connection, "locked-now", "planned", 1, "generated", "2026-12-24T19:00:00", "2026-12-24T19:45:00");
        let proposals = vec![proposal("new-1", "2026-12-24T18:00:00", "2026-12-24T18:45:00")];
        let replace = vec!["locked-now".to_string(), "already-gone".to_string()];
        let result = apply_generated_plan_in(&mut connection, "2026-12-24", "2026-12-24", &proposals, Some(&replace), "2026-12-24 17:00:00");
        assert!(result.is_err());
        // Rolled back: nothing inserted, the locked block untouched.
        assert_eq!(block_ids(&connection), vec!["locked-now"]);
    }

    #[test]
    fn apply_plan_rejects_invalid_proposals_and_allows_midnight_end() {
        let mut connection = blocks_connection();
        let backwards = vec![proposal("bad", "2026-12-24T18:45:00", "2026-12-24T18:00:00")];
        assert!(apply_generated_plan_in(&mut connection, "2026-12-24", "2026-12-24", &backwards, None, "2026-12-24 17:00:00").is_err());
        let mut manual = proposal("bad-2", "2026-12-24T18:00:00", "2026-12-24T18:45:00");
        manual.source = "manual".into();
        assert!(apply_generated_plan_in(&mut connection, "2026-12-24", "2026-12-24", &[manual], None, "2026-12-24 17:00:00").is_err());
        assert!(block_ids(&connection).is_empty());
        // Ending exactly at midnight after the last day belongs to that day.
        let midnight = vec![proposal("late", "2026-12-24T23:15:00", "2026-12-25T00:00:00")];
        apply_generated_plan_in(&mut connection, "2026-12-24", "2026-12-24", &midnight, None, "2026-12-24 17:00:00").unwrap();
        assert_eq!(block_ids(&connection), vec!["late"]);
    }

    #[test]
    fn focus_session_with_garbage_timestamps_is_rejected() {
        let mut connection = test_connection();
        let mut garbage = session_input();
        garbage.started_at = "not-a-time".into();
        assert!(save_focus_session_in(&mut connection, &garbage).is_err());
        let mut backwards = session_input();
        backwards.ended_at = Some("2026-12-25T09:00:00.000Z".into());
        assert!(save_focus_session_in(&mut connection, &backwards).is_err());
        let mut bad_target = session_input();
        bad_target.target_minutes = -5;
        assert!(save_focus_session_in(&mut connection, &bad_target).is_err());
        assert_eq!(session_count(&connection), 0);
        assert_eq!(task_actual_minutes(&connection), 10);
    }

    #[test]
    fn command_label_gates() {
        assert!(main_window_only("main"));
        assert!(!main_window_only("mini-timer"));
        assert!(!main_window_only("mini-translator"));
        assert!(mini_timer_read_allowed("mini-timer"));
        assert!(mini_timer_read_allowed("main"));
        assert!(!mini_timer_read_allowed("mini-translator"));
        assert!(close_mini_allowed("mini-timer", "mini-timer"));
        assert!(close_mini_allowed("main", "mini-translator"));
        assert!(!close_mini_allowed("mini-timer", "mini-translator"));
        assert!(!close_mini_allowed("mini-translator", "main"));
        assert!(!close_mini_allowed("main", "main"));
        assert!(mini_timer_toggle_allowed("mini-timer"));
        assert!(!mini_timer_toggle_allowed("main"));
        assert!(!mini_timer_toggle_allowed("mini-translator"));
    }

    fn settings_tables(rows: Value) -> serde_json::Map<String, Value> {
        let mut tables = serde_json::Map::new();
        tables.insert("settings".into(), rows);
        tables
    }

    #[test]
    fn backup_settings_validation() {
        let good = json!([
            {"key": "onboarding_complete", "value": "true"},
            {"key": "available_days", "value": "[1,2,3]"},
            {"key": "daily_goal_minutes", "value": "180"},
            {"key": "future_setting", "value": "anything"}
        ]);
        assert!(validate_backup_settings(&settings_tables(good)).is_ok());
        // Missing onboarding_complete would brick initializeDatabase.
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "available_days", "value": "[1]"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "yes"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "available_days", "value": "not-json"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "available_days", "value": "[1,9]"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "daily_goal_minutes", "value": "abc"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "daily_goal_minutes", "value": "-5"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": true}
        ]))).is_err());
        // Availability window must be a usable pair, judged against defaults.
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "availability_start", "value": "23:00"},
            {"key": "availability_end", "value": "22:00"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "availability_start", "value": "23:30"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "availability_start", "value": "25:00"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "theme", "value": "neon"}
        ]))).is_err());
        assert!(validate_backup_settings(&settings_tables(json!([
            {"key": "onboarding_complete", "value": "false"},
            {"key": "preferred_session_minutes", "value": "45.5"}
        ]))).is_err());
    }

    #[test]
    fn backup_settings_accept_every_theme_the_app_writes() {
        // Round-trip: each gallery theme (and legacy alias) the frontend
        // stores must validate on restore, or StudyFlow rejects its own
        // backups. Keep in sync with src/engine/themes.js THEMES.
        for theme in super::VALID_THEMES {
            let rows = json!([
                {"key": "onboarding_complete", "value": "true"},
                {"key": "theme", "value": theme}
            ]);
            assert!(
                validate_backup_settings(&settings_tables(rows)).is_ok(),
                "theme {theme} must restore"
            );
        }
        assert_eq!(super::VALID_THEMES.len(), 14, "12 gallery themes + dark/light");
    }

    #[test]
    fn restore_row_must_be_an_object() {
        let columns = ["id", "name"];
        assert!(validated_restore_row("subjects", &columns, &json!("nope")).is_err());
        assert!(validated_restore_row("subjects", &columns, &json!(["id"])).is_err());
        assert!(validated_restore_row("subjects", &columns, &json!(null)).is_err());
    }

    #[test]
    fn restore_row_with_no_recognized_columns_is_rejected() {
        let columns = ["id", "name"];
        let error = validated_restore_row("subjects", &columns, &json!({})).unwrap_err();
        assert!(error.contains("subjects"), "unexpected message: {error}");
        assert!(validated_restore_row("subjects", &columns, &json!({"unknown": 1})).is_err());
    }

    #[test]
    fn restore_row_with_nested_value_is_rejected() {
        let columns = ["id", "name"];
        let error = validated_restore_row("subjects", &columns, &json!({"id": "s1", "name": ["x"]})).unwrap_err();
        assert!(error.contains("name"), "unexpected message: {error}");
        assert!(validated_restore_row("subjects", &columns, &json!({"id": {"nested": true}})).is_err());
    }

    #[test]
    fn restore_row_ignores_unknown_columns_and_converts_scalars() {
        let columns = ["id", "name", "archived", "description"];
        let row = validated_restore_row(
            "subjects",
            &columns,
            &json!({"id": "s1", "name": "Math", "archived": true, "description": null, "future_column": [1, 2]}),
        ).unwrap();
        assert_eq!(row.len(), 4);
        assert_eq!(row[0], ("id", SqlValue::Text("s1".into())));
        assert_eq!(row[1], ("name", SqlValue::Text("Math".into())));
        assert_eq!(row[2], ("archived", SqlValue::Integer(1)));
        assert_eq!(row[3], ("description", SqlValue::Null));
    }

    #[test]
    fn auto_backup_writes_atomically_and_rotates_to_seven() {
        let dir = std::env::temp_dir().join(format!("studyflow-auto-backup-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let payload = r#"{"application":"StudyFlow","formatVersion":1,"tables":{}}"#;
        for i in 0..9 {
            write_auto_backup_in(&dir, payload, &format!("{:010}", 1_700_000_000 + i)).unwrap();
        }
        let mut names: Vec<String> = fs::read_dir(&dir).unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        assert_eq!(names.len(), AUTO_BACKUP_KEEP, "rotation keeps the newest seven: {names:?}");
        assert!(names[0].contains("1700000002"), "oldest two rotated out: {names:?}");
        assert!(!names.iter().any(|n| n.ends_with(".tmp")), "no temp file left behind");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn auto_backup_rejects_corrupt_payload_without_evicting_good_ones() {
        let dir = std::env::temp_dir().join(format!("studyflow-auto-backup-bad-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let payload = r#"{"application":"StudyFlow","formatVersion":1,"tables":{}}"#;
        write_auto_backup_in(&dir, payload, "1700000000").unwrap();
        assert!(write_auto_backup_in(&dir, "not json", "1700000001").is_err());
        assert!(write_auto_backup_in(&dir, r#"{"application":"Other"}"#, "1700000002").is_err());
        let count = fs::read_dir(&dir).unwrap().count();
        assert_eq!(count, 1, "the good backup survives corrupt attempts");
        let _ = fs::remove_dir_all(&dir);
    }
    // --- Backup export/delete/restore regression -------------------------
    // Drives the production restore core against a real migrated SQLite
    // database. The export snapshot mirrors exportWorkspace in
    // src/lib/db.ts (SELECT * per workspace table, version-1 envelope).

    const BACKUP_TABLES: [&str; 15] = [
        "subjects", "tasks", "subtasks", "lectures", "exams", "exam_topics",
        "calendar_events", "planned_blocks", "focus_sessions", "habits",
        "habit_logs", "settings", "task_resume_points", "brain_dump_items",
        "study_day_markers",
    ];
    const TEST_AVATAR: &str = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

    fn migrated_connection() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        connection.pragma_update(None, "foreign_keys", "ON").unwrap();
        for migration in [
            include_str!("../migrations/001_initial.sql"),
            include_str!("../migrations/002_exam_topic_blocks.sql"),
            include_str!("../migrations/003_resume_points_brain_dump.sql"),
            include_str!("../migrations/004_study_day_markers.sql"),
        ] {
            connection.execute_batch(migration).unwrap();
        }
        connection
    }

    fn seed_workspace(connection: &Connection) {
        connection.execute_batch(&format!(
            "
            INSERT INTO subjects(id,name,code,color,instructor,semester,description,archived,created_at,updated_at)
              VALUES('subject-1','شبكات الحاسب','NET-301','#72b6a2','د. أحمد','الفصل الأول','مادة الشبكات',0,'2026-12-01 10:00:00','2026-12-02 10:00:00');
            INSERT INTO tasks(id,title,description,subject_id,category,priority,status,due_at,start_at,estimate_minutes,actual_minutes,locked,notes,created_at,completed_at,updated_at)
              VALUES('task-1','مراجعة التوجيه','وصف المهمة بالعربية','subject-1','Study','high','in_progress','2027-01-13T12:00:00.000Z',NULL,90,25,1,'ملاحظة مهمة','2026-12-01 11:00:00',NULL,'2026-12-02 11:00:00');
            INSERT INTO subtasks(id,task_id,title,completed,sort_order,created_at)
              VALUES('sub-1','task-1','قراءة الفصل الأول',1,0,'2026-12-01 12:00:00');
            INSERT INTO lectures(id,subject_id,title,weekday,start_time,end_time,location,cycle,created_at)
              VALUES('lec-1','subject-1','محاضرة الشبكات',2,'10:00','12:00','قاعة ٣','every_week','2026-12-01 12:00:00');
            INSERT INTO exams(id,subject_id,title,starts_at,difficulty,importance,preparation_minutes,notes,created_at,updated_at)
              VALUES('exam-1','subject-1','امتحان نهائي','2027-01-13T12:00:00.000Z',4,5,600,'ركز على EPON','2026-12-01 12:00:00','2026-12-02 12:00:00');
            INSERT INTO exam_topics(id,exam_id,title,estimate_minutes,difficulty,importance,completed,notes)
              VALUES('topic-1','exam-1','التبديل والتوجيه',120,3,4,0,'');
            INSERT INTO calendar_events(id,title,event_type,starts_at,ends_at,subject_id,notes,locked,created_at)
              VALUES('event-1','تدريب كرة طائرة','personal','2026-12-30T18:00:00.000Z','2026-12-30T20:00:00.000Z',NULL,'',0,'2026-12-01 12:00:00');
            INSERT INTO planned_blocks(id,title,block_type,task_id,subject_id,starts_at,ends_at,status,locked,source,created_at,exam_topic_id)
              VALUES('block-1','جلسة مذاكرة','study','task-1','subject-1','2026-12-29T16:00:00.000Z','2026-12-29T16:45:00.000Z','planned',1,'manual','2026-12-01 12:00:00','topic-1');
            INSERT INTO focus_sessions(id,task_id,subject_id,mode,target_minutes,started_at,ended_at,elapsed_seconds,status,notes)
              VALUES('session-1','task-1','subject-1','pomodoro',25,'2026-12-28T16:00:00.000Z','2026-12-28T16:25:00.000Z',1500,'completed','جلسة جيدة');
            INSERT INTO habits(id,title,frequency,target_per_week,active,created_at)
              VALUES('habit-1','قراءة يومية','daily',7,1,'2026-12-01 12:00:00');
            INSERT INTO habit_logs(id,habit_id,log_date,completed)
              VALUES('log-1','habit-1','2026-12-28',1);
            INSERT INTO task_resume_points(task_id,note,updated_at)
              VALUES('task-1','توقفت عند صفحة ٤٢','2026-12-28 17:00:00');
            INSERT INTO brain_dump_items(id,content,state,created_task_id,created_at,updated_at)
              VALUES('dump-1','فكرة: ملخص للشبكات','open',NULL,'2026-12-28 17:00:00','2026-12-28 17:00:00');
            INSERT INTO study_day_markers(date,day_type,note,created_at,updated_at)
              VALUES('2026-12-24','rest','يوم راحة','2026-12-24 09:00:00','2026-12-24 09:00:00');
            UPDATE settings SET value='deep-tide', updated_at='2026-12-02 09:00:00' WHERE key='theme';
            UPDATE settings SET value='true', updated_at='2026-12-02 09:00:00' WHERE key='onboarding_complete';
            INSERT INTO settings(key,value,updated_at) VALUES('display_name','محمد المجتبى','2026-12-02 09:00:00');
            INSERT INTO settings(key,value,updated_at) VALUES('profile_avatar','{TEST_AVATAR}','2026-12-02 09:00:00');
            "
        )).unwrap();
    }

    fn export_snapshot(connection: &Connection) -> Value {
        let mut tables = serde_json::Map::new();
        for table in BACKUP_TABLES {
            let mut statement = connection
                .prepare(&format!("SELECT * FROM {table} ORDER BY rowid"))
                .unwrap();
            let columns: Vec<String> = statement
                .column_names()
                .iter()
                .map(|name| name.to_string())
                .collect();
            let rows = statement
                .query_map([], |row| {
                    let mut object = serde_json::Map::new();
                    for (index, column) in columns.iter().enumerate() {
                        let value: SqlValue = row.get(index)?;
                        object.insert(column.clone(), match value {
                            SqlValue::Null => Value::Null,
                            SqlValue::Integer(number) => json!(number),
                            SqlValue::Real(number) => json!(number),
                            SqlValue::Text(text) => Value::String(text),
                            SqlValue::Blob(bytes) => json!(bytes),
                        });
                    }
                    Ok(Value::Object(object))
                })
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap();
            tables.insert(table.to_string(), Value::Array(rows));
        }
        json!({
            "application": "StudyFlow",
            "formatVersion": 1,
            "exportedAt": "2026-12-29T00:00:00.000Z",
            "tables": tables,
        })
    }

    fn setting_value<'a>(snapshot: &'a Value, key: &str) -> Option<&'a str> {
        snapshot["tables"]["settings"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["key"] == key)
            .and_then(|row| row["value"].as_str())
    }

    #[test]
    fn backup_export_delete_restore_roundtrip_preserves_every_table() {
        let mut connection = migrated_connection();
        seed_workspace(&connection);
        let exported = export_snapshot(&connection);
        // Every seeded table actually carries rows, so the comparison
        // below cannot pass vacuously on empty tables.
        for table in BACKUP_TABLES {
            assert!(
                !exported["tables"][table].as_array().unwrap().is_empty(),
                "seed left {table} empty"
            );
        }

        // Delete the whole workspace, then leave decoy rows behind:
        // restore must REPLACE, never merge with what is there.
        connection.pragma_update(None, "foreign_keys", "OFF").unwrap();
        for table in BACKUP_TABLES {
            connection.execute(&format!("DELETE FROM {table}"), []).unwrap();
        }
        connection.execute_batch(
            "INSERT INTO subjects(id,name) VALUES('decoy','Decoy subject');
             INSERT INTO settings(key,value) VALUES('onboarding_complete','false');
             INSERT INTO settings(key,value) VALUES('display_name','Decoy');",
        ).unwrap();
        connection.pragma_update(None, "foreign_keys", "ON").unwrap();
        assert_ne!(export_snapshot(&connection)["tables"], exported["tables"]);

        restore_backup_into(&mut connection, &exported.to_string()).unwrap();

        let restored = export_snapshot(&connection);
        assert_eq!(restored["tables"], exported["tables"],
            "restored workspace must equal the exported one table for table");
        // Arabic user content and the profile avatar survive verbatim.
        assert_eq!(restored["tables"]["subjects"][0]["name"], "شبكات الحاسب");
        assert_eq!(restored["tables"]["tasks"][0]["title"], "مراجعة التوجيه");
        assert_eq!(restored["tables"]["task_resume_points"][0]["note"], "توقفت عند صفحة ٤٢");
        assert_eq!(setting_value(&restored, "display_name"), Some("محمد المجتبى"));
        assert_eq!(setting_value(&restored, "profile_avatar"), Some(TEST_AVATAR));
        assert_eq!(setting_value(&restored, "onboarding_complete"), Some("true"));
    }

    #[test]
    fn invalid_backups_leave_the_workspace_unchanged() {
        let mut connection = migrated_connection();
        seed_workspace(&connection);
        let exported = export_snapshot(&connection);

        let mut cases: Vec<(&str, String)> = vec![
            ("not json", "this is not json".to_string()),
            ("empty file", String::new()),
        ];
        let mut mutated = |name: &'static str, change: &dyn Fn(&mut Value)| {
            let mut backup = exported.clone();
            change(&mut backup);
            cases.push((name, backup.to_string()));
        };
        mutated("wrong application", &|b| b["application"] = json!("Other"));
        mutated("wrong format version", &|b| b["formatVersion"] = json!(2));
        mutated("missing tasks table", &|b| { b["tables"].as_object_mut().unwrap().remove("tasks"); });
        mutated("tasks not an array", &|b| b["tables"]["tasks"] = json!({"id": "task-1"}));
        mutated("corrupt onboarding setting", &|b| {
            for row in b["tables"]["settings"].as_array_mut().unwrap() {
                if row["key"] == "onboarding_complete" { row["value"] = json!("yes"); }
            }
        });
        mutated("nested task title", &|b| b["tables"]["tasks"][0]["title"] = json!({"nested": true}));
        mutated("row with no recognized columns", &|b| {
            b["tables"]["subjects"].as_array_mut().unwrap().push(json!({"future_column": 1}));
        });
        mutated("duplicate subject id", &|b| {
            let first = b["tables"]["subjects"][0].clone();
            b["tables"]["subjects"].as_array_mut().unwrap().push(first);
        });
        // Fails only inside the transaction, after the DELETEs and some
        // INSERTs: proves the rollback, not just pre-validation.
        mutated("subtask referencing a missing task", &|b| {
            b["tables"]["subtasks"][0]["task_id"] = json!("missing-task");
        });

        for (name, payload) in &cases {
            let before = export_snapshot(&connection);
            let error = restore_backup_into(&mut connection, payload)
                .expect_err(&format!("{name} must be rejected"));
            assert!(!error.is_empty(), "{name} error must explain itself");
            assert_eq!(export_snapshot(&connection)["tables"], before["tables"],
                "{name}: workspace must be unchanged after a rejected restore");
        }
        // And the untouched workspace is still the seeded one.
        assert_eq!(export_snapshot(&connection)["tables"], exported["tables"]);
    }

    #[test]
    fn legacy_backup_without_optional_tables_restores_and_clears_them() {
        let mut connection = migrated_connection();
        seed_workspace(&connection);
        let mut legacy = export_snapshot(&connection);
        let expected = legacy["tables"].clone();
        for table in ["task_resume_points", "brain_dump_items", "study_day_markers"] {
            legacy["tables"].as_object_mut().unwrap().remove(table);
        }
        restore_backup_into(&mut connection, &legacy.to_string()).unwrap();
        let restored = export_snapshot(&connection);
        for table in BACKUP_TABLES {
            if ["task_resume_points", "brain_dump_items", "study_day_markers"].contains(&table) {
                assert_eq!(restored["tables"][table], json!([]), "{table} cleared");
            } else {
                assert_eq!(restored["tables"][table], expected[table], "{table} preserved");
            }
        }
    }

}
