# Architecture

## High-level

- React/TypeScript owns presentation and interaction state.
- `@tauri-apps/plugin-sql` provides SQLite access from the frontend using parameterized queries.
- Rust registers the SQL plugin and its versioned schema migrations (initial schema plus exam-topic links on planned blocks).
- A small Rust `restore_backup` command performs restore in one SQLite transaction; dynamic table and column names are restricted to hardcoded allowlists.
- `src/engine/scheduler.js` is a pure deterministic module so it can be tested independently with Node's built-in test runner. Same-day deadlines cap session placement; expired deadlines remain overdue work rather than hard blockers.
- `src/engine/focus.js` calculates timer duration from timestamps, checkpoints verified work, and refuses to count a long unverified gap after restart as focused time.

## Data location

`sqlite:studyflow.db` resolves relative to Tauri's `AppConfig` base directory. Native Rust commands use `app.path().app_config_dir()` as well, so scheduling and restore operations open the exact same `studyflow.db` file as the SQL plugin. On Windows this is under the current user's roaming application data directory.

## Persistence model

Core tables include subjects, tasks, subtasks, lectures, exams, exam topics, calendar events, planned blocks, focus sessions, habits, habit logs, and settings.

## Scheduling flow

1. Load unfinished tasks, uncompleted exam topics, and user availability.
2. Add lectures and existing fixed blocks to busy time.
3. Score tasks by priority/deadline and exam topics by exam proximity, difficulty, and importance.
4. Subtract busy intervals from availability.
5. Place focus sessions and breaks until daily capacity is reached.
6. Keep generated exam-topic blocks linked to their originating topic through a foreign key.
7. Return unscheduled remainder transparently.
8. Show proposals and apply only after user approval.

## Security boundaries

- SQL values are bound through plugin parameters.
- Restore SQL identifiers come from fixed allowlists.
- Core operation has no network dependency.
- No AI key or personal data leaves the device in this version.
