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
assert connection.execute("SELECT COUNT(*) FROM settings").fetchone()[0] >= 5

try:
    connection.execute("INSERT INTO tasks(id, title, status) VALUES('invalid-task', 'Invalid', 'unknown')")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError("Invalid task status was not rejected by the schema")

print("PASS: migrations, default settings, subtask cascade, exam-topic SET NULL, task status constraint")
