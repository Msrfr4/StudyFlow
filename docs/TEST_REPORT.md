# Test report — current development snapshot

## Executed checks

| Test | Result | Notes |
|---|---|---|
| Scheduler priority ordering | PASS | Near deadline + assignment category materially increases task score |
| Scheduler respects availability | PASS | Proposed blocks remain inside the configured time window |
| Scheduler avoids fixed busy time | PASS | No proposed study or break block overlaps the supplied fixed event |
| Scheduler respects daily capacity | PASS | A 500-minute task with a 120-minute cap produces 120 scheduled minutes and 380 unscheduled minutes |
| Completed tasks excluded | PASS | Completed work produces no proposals |
| Exam topics enter the scheduler | PASS | An unfinished topic produces a study block linked by `exam_topic_id` |
| Completed exam topics excluded | PASS | Completed topics are not scheduled |
| Exams without chapters | PASS | The exam preparation estimate is represented as a virtual general-preparation item |
| Same-day exam cutoff | PASS | Exam preparation blocks stop at the exam start time and are not placed afterward |
| Overdue-task recovery | PASS | Previously overdue tasks remain eligible for the current day instead of being discarded |
| Focus elapsed-time calculation | PASS | Duration is derived from timestamps and capped at the configured target |
| Focus checkpoint behavior | PASS | Checkpoints preserve verified elapsed time and restart the live interval |
| Short focus recovery gap | PASS | A short gap after the latest checkpoint is included in recovered elapsed time |
| Long focus recovery gap | PASS | A long unverified gap is not counted as focused time and is surfaced for review |
| Focus target cap | PASS | Elapsed time never exceeds the configured session target |
| SQLite migrations v1 + v2 | PASS | Both schema migrations applied successfully in Python SQLite |
| Exam-topic foreign-key behavior | PASS | Deleting an exam topic clears its optional planned-block reference (`ON DELETE SET NULL`) |
| Subtask persistence and cascade | PASS | Subtasks can be stored/toggled; deleting a parent task cascades to its subtasks |
| SQLite constraints and seed settings | PASS | Default settings exist and invalid task status is rejected |
| TypeScript/TSX syntax transpilation | PASS | Source parsed through the installed global TypeScript compiler |
| Temporary-stub strict type-check | PASS | Local source passed strict checking against temporary host declarations; this is not equivalent to real dependency typings |
| Project configuration JSON | PASS | Package, TypeScript, Tauri, and capability JSON files parsed successfully |

The Node test suite currently contains **15 passing tests** (`node --test tests/*.test.mjs`). The SQLite smoke checks were executed separately using Python's built-in SQLite driver.

## Not executed

- `npm install` did not complete; the attempt timed out in this environment.
- `npm run build` could not run because React, Lucide, Vite, and Tauri frontend dependencies were not installed.
- The temporary-stub TypeScript check does not verify API compatibility with the real installed React/Tauri type declarations.
- `cargo check` / `cargo test` were not possible because Rust/Cargo were not installed.
- `tauri dev` was not possible because the Tauri CLI and native desktop toolchain were absent.
- Windows `.exe` installer build and installation test were not possible in this Linux container.
- Actual desktop UI screenshot inspection was not possible without a built frontend and desktop runtime.
- Windows sleep/resume, minimized-window timing, system notifications, and packaged-app lifecycle remain unverified on a real Windows machine.
- The Rust backup restore and generated-plan transaction commands have not been compiled or exercised through the Tauri runtime.

## Current implementation limitations

- Native Windows notifications, system tray, global shortcuts, and startup integration are not implemented.
- AI provider integration and Google Calendar sync are not implemented.
- ICS import/export is not implemented in this build.
- The planner currently generates one selected day's plan; multi-day exam revision distribution and a full weekly auto-planner remain future work.
- Task create/edit/delete and subtask add/toggle/delete are implemented. Rich recurring tasks, tags, and full task history are not implemented.
- Subject and exam records can be created and removed where supported by the UI; full edit workflows for every academic record are not yet present.
- The calendar currently shows the current week and recurring weekly lectures; week navigation and rotating A/B cycles are not implemented.
- Analytics are based on recorded sessions and task records, with daily and subject summaries; a full monthly reporting suite is not present.

## Release status

**Development snapshot — not yet a verified Windows release.** The source project, 15 Node unit tests, SQLite migration smoke checks, and static TypeScript checks exist. The full React/Tauri compile, desktop end-to-end test, and Windows installer test still need to pass before distribution as a finished release.

## Additional regression checks

- Node unit suite rerun under `TZ=UTC`: 15/15 PASS.
- Node unit suite rerun under `TZ=Africa/Cairo`: 15/15 PASS.
- Node unit suite rerun under `TZ=America/Los_Angeles`: 15/15 PASS.
- Temporary-stub strict TypeScript/TSX check rerun after the SQL query updates: PASS. This remains a source-level check only, not a substitute for compiling against the real installed package declarations.
- Tauri SQL query binding audit: frontend SQLite statements use the plugin's numbered `$1`, `$2`, ... binding syntax; Rust `rusqlite` commands use their own numbered `?1`, `?2`, ... syntax.
- Database path audit: frontend SQL plugin and native Rust commands resolve `studyflow.db` through the same Tauri `AppConfig` directory.

The official SQL plugin documentation is the source for SQLite's numbered `$#` parameter syntax and the `AppConfig` database path. Those integration details still require runtime confirmation after installing dependencies and building the desktop application.
