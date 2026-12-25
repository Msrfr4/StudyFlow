CREATE TABLE IF NOT EXISTS study_day_markers (
  date TEXT PRIMARY KEY NOT NULL
    CHECK(length(date) = 10 AND date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(date) = date),
  day_type TEXT NOT NULL CHECK(day_type IN ('rest', 'exception')),
  note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 500),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_study_day_markers_type_date
  ON study_day_markers(day_type, date);
