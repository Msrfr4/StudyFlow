CREATE TABLE IF NOT EXISTS task_resume_points (
  task_id TEXT PRIMARY KEY NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  note TEXT NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 1000),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS brain_dump_items (
  id TEXT PRIMARY KEY NOT NULL,
  content TEXT NOT NULL CHECK(length(trim(content)) BETWEEN 1 AND 2000),
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open', 'resolved', 'converted')),
  created_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_brain_dump_open_created
  ON brain_dump_items(state, created_at DESC);
