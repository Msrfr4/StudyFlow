# Changelog

## 0.2.0 — Focus Room & Weekly Planning

- Redesigned Focus Room with a layered timer presentation, animated activity states, and interactive duration presets.
- Added four locally generated soundscapes: rain on glass, quiet ocean, forest dusk, and original soft-key ambience.
- Added ambience playback controls, volume adjustment, remembered sound profile, and automatic audio cleanup when leaving Focus Room.
- Added a seven-day scheduling engine that carries remaining task and exam-topic effort forward between days.
- Added a day/week planning horizon selector and grouped weekly schedule review.
- Added transactional date-range plan application that replaces only unlocked generated blocks and preserves manual and locked events.
- Added automated weekly planner and ambient soundscape tests.
- Updated the Windows GitHub Actions workflow to validate builds on upgrade branches.

## 0.1.0 — Initial development build

- Created a clean Tauri 2 / React / TypeScript / Rust project.
- Added SQLite schema and versioned migrations.
- Added subject, task, exam, lecture, focus, habit, and planned-block persistence.
- Added deterministic daily scheduling engine and automated tests.
- Added dashboard, daily planner, calendar, tasks, subjects, exams, focus, habits, analytics, and settings views.
- Added task editing and subtask add/toggle/delete controls.
- Added timestamp-based focus checkpoints and recovery-gap handling with unit tests.
- Added exam-start cutoffs to prevent planning study blocks after an exam and preserved overdue tasks as schedulable recovery work.
- Added local JSON backup and native transactional restore command.
- Added Windows build script and release documentation.
