"""Run database migration and relationship smoke checks using Python's stdlib SQLite."""
from pathlib import Path
import sqlite3

ROOT = Path(__file__).resolve().parents[1]
connection = sqlite3.connect(":memory:")
connection.execute("PRAGMA foreign_keys = ON")

for migration in sorted((ROOT / "src-tauri" / "migrations").glob("*.sql")):
    connection.executescript(migration.read_text(encoding="utf-8"))

connection.execute("INSERT INTO subjects(id, name) VALUES('subject-1', 'Computer Networks')")
connection.execute("INSERT INTO tasks(id, title, subject_id) VALUES('task-1', 'Review switching', 'subject-1')")
connection.execute("INSERT INTO task_resume_points(task_id, note) VALUES('task-1', 'Stopped at page 42')")
assert connection.execute("SELECT note FROM task_resume_points WHERE task_id = 'task-1'").fetchone()[0] == "Stopped at page 42"

connection.execute("INSERT INTO brain_dump_items(id, content) VALUES('dump-1', 'Remember to review EPON')")
connection.execute("UPDATE brain_dump_items SET state='converted', created_task_id='task-1' WHERE id='dump-1'")
assert connection.execute("SELECT state, created_task_id FROM brain_dump_items WHERE id='dump-1'").fetchone() == ("converted", "task-1")

connection.execute("INSERT INTO subtasks(id, task_id, title) VALUES('step-1', 'task-1', 'Read the chapter')")
connection.execute("UPDATE subtasks SET completed = 1 WHERE id = 'step-1'")
assert connection.execute("SELECT completed FROM subtasks WHERE id = 'step-1'").fetchone()[0] == 1

connection.execute("INSERT INTO exams(id, subject_id, title, starts_at) VALUES('exam-1', 'subject-1', 'Final', '2026-12-27T09:00:00Z')")
connection.execute("INSERT INTO exam_topics(id, exam_id, title) VALUES('topic-1', 'exam-1', 'Chapter 1')")
connection.execute("INSERT INTO planned_blocks(id, title, exam_topic_id, starts_at, ends_at) VALUES('block-1', 'Chapter 1', 'topic-1', '2026-12-24T16:00:00Z', '2026-12-24T16:45:00Z')")
connection.execute("DELETE FROM exam_topics WHERE id = 'topic-1'")
assert connection.execute("SELECT exam_topic_id FROM planned_blocks WHERE id = 'block-1'").fetchone()[0] is None

connection.execute("DELETE FROM tasks WHERE id = 'task-1'")
assert connection.execute("SELECT COUNT(*) FROM subtasks WHERE task_id = 'task-1'").fetchone()[0] == 0
assert connection.execute("SELECT COUNT(*) FROM task_resume_points WHERE task_id = 'task-1'").fetchone()[0] == 0
assert connection.execute("SELECT created_task_id FROM brain_dump_items WHERE id = 'dump-1'").fetchone()[0] is None
assert connection.execute("SELECT COUNT(*) FROM settings").fetchone()[0] >= 5
connection.execute("INSERT INTO study_day_markers(date, day_type, note) VALUES('2026-12-24', 'rest', 'Recovery day')")
assert connection.execute("SELECT day_type, note FROM study_day_markers WHERE date = '2026-12-24'").fetchone() == ("rest", "Recovery day")
connection.execute("UPDATE study_day_markers SET day_type='exception', note='Travel' WHERE date='2026-12-24'")
assert connection.execute("SELECT day_type, note FROM study_day_markers WHERE date = '2026-12-24'").fetchone() == ("exception", "Travel")
try:
    connection.execute("INSERT INTO study_day_markers(date, day_type) VALUES('2026-12-25', 'holiday')")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Invalid study day marker type was not rejected")

try:
    connection.execute("INSERT INTO study_day_markers(date, day_type) VALUES('2026-02-31', 'rest')")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Invalid study day date was not rejected")


try:
    connection.execute("INSERT INTO tasks(id, title, status) VALUES('invalid-task', 'Invalid', 'unknown')")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Invalid task status was not rejected by the schema")

# --- Focus-session statistics and idempotent save semantics -----------------
# These mirror the production predicates in getAnalytics/getStudyRhythmData
# (completed study modes only, positive elapsed) and the Rust
# save_focus_session transaction (INSERT OR IGNORE by id, task
# actual_minutes incremented only when a row was actually inserted).
from datetime import datetime, timedelta, timezone

connection.execute("INSERT INTO subjects(id, name) VALUES('subject-2', 'Image Processing')")
connection.execute("INSERT INTO tasks(id, title, subject_id) VALUES('task-2', 'Review morphology', 'subject-2')")

VALID_FOCUS = "status = 'completed' AND mode IN ('pomodoro', 'deep', 'flowtime') AND elapsed_seconds > 0"

# More than 100 sessions: aggregates must cover every row, not a page of them.
# Started in 2020 so they cannot leak into the today-bounds checks below.
expected_seconds = 0
for index in range(150):
    elapsed = 600 + index
    expected_seconds += elapsed
    connection.execute(
        "INSERT INTO focus_sessions(id, task_id, subject_id, mode, started_at, ended_at, elapsed_seconds, status)"
        " VALUES(?, 'task-2', 'subject-2', ?, '2020-01-01T10:00:00.000Z', '2020-01-01T10:25:00.000Z', ?, 'completed')",
        (f"bulk-{index}", ["pomodoro", "deep", "flowtime"][index % 3], elapsed),
    )
total_seconds, total_sessions = connection.execute(
    f"SELECT COALESCE(SUM(elapsed_seconds), 0), COUNT(*) FROM focus_sessions WHERE {VALID_FOCUS}"
).fetchone()
assert (total_seconds, total_sessions) == (expected_seconds, 150), (total_seconds, total_sessions)

# Cancelled/incomplete sessions, breaks, and non-positive elapsed never count.
for session_id, mode, status, elapsed in [
    ("excluded-cancelled", "pomodoro", "cancelled", 1500),
    ("excluded-incomplete", "deep", "incomplete", 1500),
    ("excluded-break", "short", "completed", 300),
    ("excluded-long-break", "long", "completed", 900),
    ("excluded-zero", "pomodoro", "completed", 0),
    ("excluded-negative", "pomodoro", "completed", -600),
]:
    connection.execute(
        "INSERT INTO focus_sessions(id, task_id, subject_id, mode, started_at, elapsed_seconds, status)"
        " VALUES(?, 'task-2', 'subject-2', ?, '2020-01-02T10:00:00.000Z', ?, ?)",
        (session_id, mode, elapsed, status),
    )
total_seconds, total_sessions = connection.execute(
    f"SELECT COALESCE(SUM(elapsed_seconds), 0), COUNT(*) FROM focus_sessions WHERE {VALID_FOCUS}"
).fetchone()
assert (total_seconds, total_sessions) == (expected_seconds, 150), (total_seconds, total_sessions)

# Today bounds: local midnights converted to ISO instants, [start, tomorrow).
# A session exactly at local midnight belongs to the day starting then.
local_now = datetime.now().astimezone()
today_start_local = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
tomorrow_start_local = today_start_local + timedelta(days=1)


def iso_z(moment):
    return moment.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


today_start, tomorrow_start = iso_z(today_start_local), iso_z(tomorrow_start_local)
for session_id, started, elapsed in [
    ("bound-before", today_start_local - timedelta(seconds=1), 111),
    ("bound-at-start", today_start_local, 222),
    ("bound-before-end", tomorrow_start_local - timedelta(seconds=1), 333),
    ("bound-at-end", tomorrow_start_local, 444),
]:
    connection.execute(
        "INSERT INTO focus_sessions(id, task_id, subject_id, mode, started_at, elapsed_seconds, status)"
        " VALUES(?, 'task-2', 'subject-2', 'pomodoro', ?, ?, 'completed')",
        (session_id, iso_z(started), elapsed),
    )
today_seconds, today_sessions = connection.execute(
    f"SELECT COALESCE(SUM(elapsed_seconds), 0), COUNT(*) FROM focus_sessions"
    f" WHERE {VALID_FOCUS} AND started_at >= ? AND started_at < ?",
    (today_start, tomorrow_start),
).fetchone()
assert (today_seconds, today_sessions) == (222 + 333, 2), (today_seconds, today_sessions)
# Local-day grouping agrees: the at-start session groups under today's local date.
grouped_day = connection.execute(
    "SELECT date(started_at, 'localtime') FROM focus_sessions WHERE id = 'bound-at-start'"
).fetchone()[0]
assert grouped_day == today_start_local.strftime("%Y-%m-%d"), grouped_day

# Decided product rule (Mohamed, PR #20): a session crossing local midnight
# counts entirely to its START day; its time is never split across days.
# Started 23:30 yesterday local, ended 00:30 today local, 3600s elapsed:
# yesterday's window gets all 3600s, today's window gets none of it.
cross_start = today_start_local - timedelta(minutes=30)
cross_end = today_start_local + timedelta(minutes=30)
connection.execute(
    "INSERT INTO focus_sessions(id, task_id, subject_id, mode, started_at, ended_at, elapsed_seconds, status)"
    " VALUES('bound-cross-midnight', 'task-2', 'subject-2', 'deep', ?, ?, 3600, 'completed')",
    (iso_z(cross_start), iso_z(cross_end)),
)
yesterday_start = iso_z(today_start_local - timedelta(days=1))
cross_in_yesterday = connection.execute(
    f"SELECT COALESCE(SUM(elapsed_seconds), 0) FROM focus_sessions"
    f" WHERE {VALID_FOCUS} AND id = 'bound-cross-midnight' AND started_at >= ? AND started_at < ?",
    (yesterday_start, today_start),
).fetchone()[0]
cross_in_today = connection.execute(
    f"SELECT COALESCE(SUM(elapsed_seconds), 0) FROM focus_sessions"
    f" WHERE {VALID_FOCUS} AND id = 'bound-cross-midnight' AND started_at >= ? AND started_at < ?",
    (today_start, tomorrow_start),
).fetchone()[0]
assert (cross_in_yesterday, cross_in_today) == (3600, 0), (cross_in_yesterday, cross_in_today)
cross_grouped_day = connection.execute(
    "SELECT date(started_at, 'localtime') FROM focus_sessions WHERE id = 'bound-cross-midnight'"
).fetchone()[0]
assert cross_grouped_day == (today_start_local - timedelta(days=1)).strftime("%Y-%m-%d"), cross_grouped_day
connection.commit()


def save_focus_session(session_id, task_id, mode, elapsed_seconds, status="completed"):
    """Mirror the Rust transaction: insert-or-ignore, increment only if inserted."""
    connection.execute("BEGIN")
    try:
        cursor = connection.execute(
            "INSERT OR IGNORE INTO focus_sessions(id, task_id, subject_id, mode, target_minutes,"
            " started_at, ended_at, elapsed_seconds, status, notes)"
            " VALUES(?, ?, 'subject-2', ?, 25, '2020-01-03T10:00:00.000Z',"
            " '2020-01-03T10:25:00.000Z', ?, ?, '')",
            (session_id, task_id, mode, elapsed_seconds, status),
        )
        inserted = cursor.rowcount == 1
        if inserted and task_id and status == "completed" and mode in ("pomodoro", "deep", "flowtime") and elapsed_seconds > 0:
            connection.execute(
                "UPDATE tasks SET actual_minutes = actual_minutes + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                (round(elapsed_seconds / 60), task_id),
            )
        connection.execute("COMMIT")
        return inserted
    except Exception:
        connection.execute("ROLLBACK")
        raise


# First save inserts and increments once; a retry with the same id is a no-op.
assert save_focus_session("save-1", "task-2", "pomodoro", 1500) is True
assert connection.execute("SELECT actual_minutes FROM tasks WHERE id = 'task-2'").fetchone()[0] == 25
assert save_focus_session("save-1", "task-2", "pomodoro", 1500) is False
assert connection.execute("SELECT actual_minutes FROM tasks WHERE id = 'task-2'").fetchone()[0] == 25
assert connection.execute("SELECT COUNT(*) FROM focus_sessions WHERE id = 'save-1'").fetchone()[0] == 1

# Breaks and cancelled sessions insert but never increment the task.
assert save_focus_session("save-break", "task-2", "short", 300) is True
assert save_focus_session("save-cancelled", "task-2", "pomodoro", 1500, status="cancelled") is True
assert connection.execute("SELECT actual_minutes FROM tasks WHERE id = 'task-2'").fetchone()[0] == 25

# A foreign-key failure rolls the whole transaction back: neither the valid
# session inserted earlier in the transaction nor any increment survives.
connection.execute("BEGIN")
connection.execute(
    "INSERT OR IGNORE INTO focus_sessions(id, task_id, mode, started_at, elapsed_seconds, status)"
    " VALUES('save-rolled-back', 'task-2', 'deep', '2020-01-03T11:00:00.000Z', 3600, 'completed')"
)
connection.execute("UPDATE tasks SET actual_minutes = actual_minutes + 60 WHERE id = 'task-2'")
try:
    # INSERT OR IGNORE does not suppress foreign-key violations.
    connection.execute(
        "INSERT OR IGNORE INTO focus_sessions(id, task_id, mode, started_at, elapsed_seconds, status)"
        " VALUES('save-bad-fk', 'missing-task', 'deep', '2020-01-03T12:00:00.000Z', 3600, 'completed')"
    )
except sqlite3.IntegrityError:
    connection.execute("ROLLBACK")
else:
    raise AssertionError("Focus session with a missing task was not rejected by the foreign key")
assert connection.execute("SELECT COUNT(*) FROM focus_sessions WHERE id = 'save-rolled-back'").fetchone()[0] == 0
assert connection.execute("SELECT actual_minutes FROM tasks WHERE id = 'task-2'").fetchone()[0] == 25

# The same failure through the save helper propagates and leaves no row.
try:
    save_focus_session("save-bad-task", "missing-task", "pomodoro", 1500)
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Save with a missing task was not rejected by the foreign key")
assert connection.execute("SELECT COUNT(*) FROM focus_sessions WHERE id = 'save-bad-task'").fetchone()[0] == 0
assert connection.execute("SELECT actual_minutes FROM tasks WHERE id = 'task-2'").fetchone()[0] == 25

print("PASS: migrations, default settings, task resume-point cascade, Brain Dump task reference, subtask cascade, exam-topic SET NULL, task status constraint, focus aggregates over 150 sessions, excluded session kinds, today local-midnight bounds, midnight-crossing session counts to start day, idempotent focus save, FK rollback")
