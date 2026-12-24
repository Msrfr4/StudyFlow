use rusqlite::{params_from_iter, types::Value as SqlValue, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use url::Url;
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
fn apply_generated_plan(app: AppHandle, start_date: String, end_date: String, proposals: Vec<PlanBlockInput>) -> Result<(), String> {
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
    transaction.execute(
        "DELETE FROM planned_blocks WHERE source='generated' AND locked=0 AND date(starts_at,'localtime') BETWEEN date(?1) AND date(?2)",
        rusqlite::params![start_date, end_date],
    ).map_err(|e| e.to_string())?;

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
        ("subtasks", vec!["id","task_id","title","completed","sort_order","created_at"]),
        ("lectures", vec!["id","subject_id","title","weekday","start_time","end_time","location","cycle","created_at"]),
        ("exams", vec!["id","subject_id","title","starts_at","difficulty","importance","preparation_minutes","notes","created_at","updated_at"]),
        ("exam_topics", vec!["id","exam_id","title","estimate_minutes","difficulty","importance","completed","notes"]),
        ("calendar_events", vec!["id","title","event_type","starts_at","ends_at","subject_id","notes","locked","created_at"]),
        ("planned_blocks", vec!["id","title","block_type","task_id","exam_topic_id","subject_id","starts_at","ends_at","status","locked","source","created_at"]),
        ("focus_sessions", vec!["id","task_id","subject_id","mode","target_minutes","started_at","ended_at","elapsed_seconds","status","notes"]),
        ("habits", vec!["id","title","frequency","target_per_week","active","created_at"]),
        ("habit_logs", vec!["id","habit_id","log_date","completed"]),
        ("settings", vec!["key","value","updated_at"]),
    ];

    for (table, _) in &table_columns {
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

    for table in ["habit_logs","habits","focus_sessions","planned_blocks","calendar_events","exam_topics","exams","lectures","subtasks","tasks","subjects","settings"] {
        transaction.execute(&format!("DELETE FROM {table}"), []).map_err(|e| e.to_string())?;
    }

    for (table, allowed_columns) in &table_columns {
        let records = tables.get(*table).and_then(Value::as_array).expect("validated table");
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

#[derive(Serialize, Clone)]
struct GoogleOAuthCallback {
    state: String,
    code: Option<String>,
    error: Option<String>,
}

#[tauri::command]
fn google_oauth_start(app: AppHandle, expected_state: String) -> Result<String, String> {
    if expected_state.len() < 40 || expected_state.len() > 128 {
        return Err("The Google sign-in state is invalid.".into());
    }
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Could not start the local Google sign-in callback: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;

    thread::spawn(move || {
        let started = Instant::now();
        while started.elapsed() < Duration::from_secs(180) {
            match listener.accept() {
                Ok((mut stream, _peer)) => {
                    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                    let mut buffer = [0_u8; 8192];
                    let read = stream.read(&mut buffer).unwrap_or(0);
                    let request = String::from_utf8_lossy(&buffer[..read]);
                    let target = request.lines().next().and_then(|line| line.split_whitespace().nth(1)).unwrap_or("/");
                    let parsed = Url::parse(&format!("http://127.0.0.1:{port}{target}"));
                    let parsed = match parsed {
                        Ok(value) if (value.path() == "/" || value.path() == "/oauth2/callback") => value,
                        _ => {
                            let body = "<!doctype html><title>StudyFlow</title><p>Return to StudyFlow to finish signing in.</p>";
                            let response = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
                            let _ = stream.write_all(response.as_bytes());
                            continue;
                        }
                    };
                    let values: std::collections::HashMap<String, String> = parsed.query_pairs().map(|(key, value)| (key.into_owned(), value.into_owned())).collect();
                    let returned_state = values.get("state").cloned().unwrap_or_default();
                    if returned_state != expected_state {
                        let body = "<!doctype html><title>StudyFlow</title><p>This sign-in response could not be verified. Return to StudyFlow and try again.</p>";
                        let response = format!("HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
                        let _ = stream.write_all(response.as_bytes());
                        continue;
                    }
                    let callback = GoogleOAuthCallback {
                        state: returned_state,
                        code: values.get("code").cloned(),
                        error: values.get("error").cloned(),
                    };
                    let body = "<!doctype html><html><head><meta charset='utf-8'><title>StudyFlow</title></head><body style='font-family:Segoe UI,Arial,sans-serif;background:#10171d;color:#eaf3ee;display:grid;place-items:center;min-height:90vh'><main style='text-align:center'><h2>You're all set</h2><p>You can close this tab and return to StudyFlow.</p></main></body></html>";
                    let response = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body);
                    let _ = stream.write_all(response.as_bytes());
                    let _ = app.emit("google-oauth-callback", callback);
                    return;
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(80)),
                Err(_) => return,
            }
        }
        let _ = app.emit("google-oauth-callback", GoogleOAuthCallback {
            state: expected_state,
            code: None,
            error: Some("timeout".into()),
        });
    });

    Ok(format!("http://127.0.0.1:{port}/"))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "The destination URL is invalid.".to_string())?;
    let allowed_hosts = [
        "accounts.google.com",
        "console.cloud.google.com",
        "music.youtube.com",
        "youtube.com",
        "www.youtube.com",
        "youtu.be",
        "calendar.google.com",
    ];
    if parsed.scheme() != "https" || !parsed.username().is_empty() || parsed.password().is_some()
        || !parsed.host_str().map(|host| allowed_hosts.contains(&host)).unwrap_or(false) {
        return Err("StudyFlow blocked this external destination for safety.".into());
    }
    open::that(parsed.as_str()).map_err(|e| format!("Could not open your default browser: {e}"))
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
    ];

    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:studyflow.db", migrations)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![restore_backup, apply_generated_plan, google_oauth_start, open_external_url])
        .run(tauri::generate_context!())
        .expect("error while running StudyFlow");
}
