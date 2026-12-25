mod connections;

use rusqlite::{params_from_iter, types::Value as SqlValue, Connection};
use serde::Deserialize;
use serde_json::Value;
use std::fs;
use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{Migration, MigrationKind};

fn json_to_sql(value: &Value) -> SqlValue {
    match value {
        Value::Null => SqlValue::Null,
        Value::Bool(value) => SqlValue::Integer(if *value { 1 } else { 0 }),
        Value::Number(value) => {
            if let Some(integer) = value.as_i64() { SqlValue::Integer(integer) }
            else if let Some(float) = value.as_f64() { SqlValue::Real(float) }
            else { SqlValue::Text(value.to_string()) }
        }
        Value::String(value) => SqlValue::Text(value.clone()),
        Value::Array(_) | Value::Object(_) => SqlValue::Text(value.to_string()),
    }
}


#[derive(Deserialize)]
struct PlanBlockInput {
    id: String,
    title: String,
    block_type: String,
    task_id: Option<String>,
    exam_topic_id: Option<String>,
    subject_id: Option<String>,
    starts_at: String,
    ends_at: String,
    locked: i64,
    source: String,
}

#[tauri::command]
fn apply_generated_plan(app: AppHandle, start_date: String, end_date: String, proposals: Vec<PlanBlockInput>, replace_block_ids: Option<Vec<String>>) -> Result<(), String> {
    let valid_shape = |value: &str| value.len() == 10 && value.chars().all(|c| c.is_ascii_digit() || c == '-');
    if !valid_shape(&start_date) || !valid_shape(&end_date) || start_date > end_date {
        return Err("The planning date range is invalid.".into());
    }

    let data_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let mut connection = Connection::open(data_dir.join("studyflow.db")).map_err(|e| e.to_string())?;
    connection.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;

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
            transaction.execute(
                "DELETE FROM planned_blocks WHERE id=?1 AND source='generated' AND locked=0 AND status='planned' AND NOT (datetime(starts_at,'localtime') <= datetime('now','localtime') AND datetime(ends_at,'localtime') > datetime('now','localtime')) AND date(starts_at,'localtime') BETWEEN date(?2) AND date(?3)",
                rusqlite::params![block_id, start_date, end_date],
            ).map_err(|e| e.to_string())?;
        }
    } else {
        transaction.execute(
            "DELETE FROM planned_blocks WHERE source='generated' AND locked=0 AND date(starts_at,'localtime') BETWEEN date(?1) AND date(?2)",
            rusqlite::params![start_date, end_date],
        ).map_err(|e| e.to_string())?;
    }

    for block in proposals {
        if block.ends_at <= block.starts_at {
            return Err("A proposed study block has an invalid time range.".into());
        }
        let block_is_in_range: i64 = transaction.query_row(
            "SELECT CASE WHEN date(?1,'localtime') BETWEEN date(?2) AND date(?3) AND date(?4,'localtime') BETWEEN date(?2) AND date(?3) THEN 1 ELSE 0 END",
            rusqlite::params![block.starts_at, start_date, end_date, block.ends_at],
            |row| row.get(0),
        ).map_err(|e| e.to_string())?;
        if block_is_in_range != 1 {
            return Err("A proposed study block falls outside the selected planning range.".into());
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
fn restore_backup(app: AppHandle, backup_json: String) -> Result<(), String> {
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

    let data_dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let db_path = data_dir.join("studyflow.db");
    let mut connection = Connection::open(db_path).map_err(|e| e.to_string())?;
    connection.pragma_update(None, "foreign_keys", "ON").map_err(|e| e.to_string())?;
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
            let object = record.as_object().ok_or_else(|| format!("An invalid row was found in {table}."))?;
            let selected: Vec<&str> = allowed_columns.iter().copied().filter(|column| object.contains_key(*column)).collect();
            if selected.is_empty() { continue; }
            let columns = selected.join(",");
            let placeholders = vec!["?"; selected.len()].join(",");
            let sql = format!("INSERT INTO {table} ({columns}) VALUES ({placeholders})");
            let values: Vec<SqlValue> = selected.iter().map(|column| json_to_sql(&object[*column])).collect();
            transaction.execute(&sql, params_from_iter(values.iter())).map_err(|e| format!("Could not restore {table}: {e}"))?;
        }
    }

    transaction.commit().map_err(|e| e.to_string())?;
    Ok(())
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

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:studyflow.db", migrations)
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            restore_backup,
            apply_generated_plan,
            connections::open_external_url,
            connections::check_connectivity
        ])
        .run(tauri::generate_context!())
        .expect("error while running StudyFlow");
}
