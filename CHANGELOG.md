# Changelog

## 0.1.0 — Initial development build

- Created a clean Tauri 2 / React / TypeScript / Rust project.
- Added SQLite schema and versioned migration.
- Added subject, task, exam, lecture, focus, habit, and planned-block persistence.
- Added deterministic daily scheduling engine and automated tests.
- Added dashboard, daily planner, calendar, tasks, subjects, exams, focus, habits, analytics, and settings views.
- Added task editing and subtask add/toggle/delete controls.
- Added timestamp-based focus checkpoints and recovery-gap handling with unit tests.
- Added exam-start cutoffs to prevent planning study blocks after an exam and preserved overdue tasks as schedulable recovery work.
- Added edit-task and delete-subtask actions.
- Added local JSON backup and native transactional restore command.
- Added Windows build script and release documentation.

This is an initial development build. The Windows installer has not been compiled or verified in the current Linux environment.
