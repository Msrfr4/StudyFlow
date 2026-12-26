# Test report — StudyFlow v0.5.0 development candidate

## Current CI verification

The current app version remains v0.5.0. PR #19 was squash-merged into `main` as `54aeac2a`; its feature commit `ef7595d8` passed the final Windows and Android PR workflows.

- PR #7 added the in-app Focus/Break completion chime.
- PR #9 added offline Arabic/English Quick Capture.
- PR #11 added Resume Points, Brain Dump, migration 003, and backup compatibility.
- PR #12 added the distraction-free Minimal Focus presentation.
- PR #15 added Energy Levels; PR #16 added Rescue Mode; PR #18 added preview-first missed-work replanning.
- PR #19 added Planned Rest / Exception Day markers, transparent continuity streaks, migration 004, and backup compatibility.

| Change | Platform | Workflow run | Result | Artifact |
|---|---|---:|---|---|
| PR #11 — Resume Point + Brain Dump | Windows x64 | [51786468076](https://github.com/Msrfr4/StudyFlow/actions/runs/51786468076) | PASS — 49/49 Node tests, SQLite smoke test, NSIS build, output verification, upload | `StudyFlow-Windows-x64` |
| PR #11 — Resume Point + Brain Dump | Android ARM64 | [51786468250](https://github.com/Msrfr4/StudyFlow/actions/runs/51786468250) | PASS — 49/49 Node tests, Android initialization, ARM64 APK build, output verification, upload | `StudyFlow-Android-APK` |
| PR #12 — Minimal Focus | Windows x64 | [51788280464](https://github.com/Msrfr4/StudyFlow/actions/runs/51788280464) | PASS — 49/49 Node tests, SQLite smoke test, NSIS build, output verification, upload | `StudyFlow-Windows-x64` |
| PR #12 — Minimal Focus | Android ARM64 | [51788280445](https://github.com/Msrfr4/StudyFlow/actions/runs/51788280445) | PASS — 49/49 Node tests, Android initialization, ARM64 APK build, output verification, upload | `StudyFlow-Android-APK` |
| PR #19 — Planned Rest / Exception Days | Windows x64 | [51827131636](https://github.com/Msrfr4/StudyFlow/actions/runs/51827131636) | PASS — 108/108 Node tests, SQLite migration smoke test, NSIS installer/executable build, output verification, upload | `StudyFlow-Windows-x64` |
| PR #19 — Planned Rest / Exception Days | Android ARM64 | [51827131596](https://github.com/Msrfr4/StudyFlow/actions/runs/51827131596) | PASS — 108/108 Node tests, Android initialization, ARM64 debug APK build, output verification, upload | `StudyFlow-Android-APK` |

PR #19 artifacts were uploaded successfully and remain available until 2027-01-08. CI success is not evidence of physical-device installation, packaged-app runtime, or complete manual visual QA; those checks remain outstanding.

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
| Quick Capture Arabic/English parser | PASS | Parses Arabic and English relative dates, weekdays, explicit times, and date-only deadlines |
| Quick Capture ambiguous time handling | PASS | Does not guess AM/PM for `بكرة 7`; requires an explicit choice |
| Quick Capture Arabic-Indic digits | PASS | Normalizes Arabic-Indic digits and handles Arabic AM/PM markers including diacritics |
| Quick Capture invalid/empty input | PASS | Rejects invalid times and creates no task from empty input |
| Timer alert unavailable-audio fallback | PASS | Alert helper safely returns when audio is unavailable |
| Timer alert chime scheduling | PASS | Three notes are scheduled with bounded attack/release timing |
| SQLite migrations v1 + v2 + v3 | PASS | Initial schema, exam-topic linkage, Resume Points and Brain Dump migrations applied successfully in Python SQLite |
| Exam-topic foreign-key behavior | PASS | Deleting an exam topic clears its optional planned-block reference (`ON DELETE SET NULL`) |
| Resume Point task cascade | PASS | Deleting a task cascades to its Resume Point row |
| Brain Dump task reference | PASS | Converted-task reference is optional and uses `ON DELETE SET NULL` |
| Brain Dump idempotent conversion | PASS | A retry uses the stable target task ID instead of creating a duplicate |
| Backup compatibility | PASS | Legacy v1 backups normalize missing optional tables; current Resume Point and Brain Dump data are included in backup/restore |
| Subtask persistence and cascade | PASS | Subtasks can be stored/toggled; deleting a parent task cascades to its subtasks |
| SQLite constraints and seed settings | PASS | Default settings exist and invalid task status is rejected |
| TypeScript/TSX syntax transpilation | PASS | Source parsed through the installed global TypeScript compiler |
| Temporary-stub strict type-check | PASS | Local source passed strict checking against temporary host declarations; this is not equivalent to real dependency typings |
| Project configuration JSON | PASS | Package, TypeScript, Tauri, and capability JSON files parsed successfully |

The Node test suite contains **49 passing tests** (`node --test tests/*.test.mjs`), including Quick Capture parser, timer-alert, Resume Point/Brain Dump backup compatibility, and other engine tests. PR #11 and PR #12 each confirmed 49/49 pass on both Windows and Android. The Windows SQLite smoke check also verified migration 003 and its foreign-key/cascade behavior.

## Manual checks still outstanding

- Install and launch the Windows installer on a real Windows desktop; verify first launch, local database persistence, and uninstall/update behavior.
- Install the Android debug APK on a physical ARM64 phone; verify first launch, database persistence, navigation, and timer behavior.
- Test Windows sleep/resume, minimized-window timing, native notifications, and packaged-app lifecycle.
- Test Android foreground/background, screen lock, notification permission, battery optimization, force-stop, and timer delivery.
- Perform live visual inspection of Minimal Focus at 1366×768 and 1920×1080, both themes, and common Android phone sizes; verify keyboard Escape and touch exit.
- Verify Brain Dump entry conversion and Resume Point save/edit through the packaged UI on both platforms.
- Exercise the Rust backup restore and generated-plan transaction through the packaged Tauri runtime (CI compiles them, but the smoke suite does not cover every runtime path).

## Current implementation limitations

- Native Windows notifications, system tray, global shortcuts, and startup integration are not implemented.
- The in-app completion chime is implemented; guaranteed background/closed-app notifications are not.
- AI provider integration, Muse Connector/MCP remote control, and Google Calendar sync are not implemented.
- Flowtime, energy-aware ranking, Rescue Mode, automated missed-task replanning, and Planned Rest / Exception Day tracking are implemented and merged (PRs #14–#19).
- ICS import/export is not implemented in this build.
- The planner currently generates one selected day's plan; multi-day exam revision distribution and a full weekly auto-planner remain future work.
- Task create/edit/delete and subtask add/toggle/delete are implemented. Rich recurring tasks, tags, and full task history are not implemented.
- Subject and exam records can be created and removed where supported by the UI; full edit workflows for every academic record are not yet present.
- The calendar currently shows the current week and recurring weekly lectures; week navigation and rotating A/B cycles are not implemented.
- Analytics are based on recorded sessions and task records, with daily and subject summaries; a full monthly reporting suite is not present.

## Release status

**v0.5.0 CI-packaged development candidate.** Windows and Android CI builds and automated tests pass, but physical-device installation, packaged runtime, background/notification lifecycle, and manual visual verification remain outstanding. Do not describe this as a fully manually verified public release.

## Earlier baseline regression checks (before Quick Capture)

- Earlier baseline Node suite rerun under `TZ=UTC`: 15/15 PASS.
- Earlier baseline Node suite rerun under `TZ=Africa/Cairo`: 15/15 PASS.
- Earlier baseline Node suite rerun under `TZ=America/Los_Angeles`: 15/15 PASS.
- Temporary-stub strict TypeScript/TSX check rerun after the SQL query updates: PASS. This remains a source-level check only, not a substitute for compiling against the real installed package declarations.
- Tauri SQL query binding audit: frontend SQLite statements use the plugin's numbered `$1`, `$2`, ... binding syntax; Rust `rusqlite` commands use their own numbered `?1`, `?2`, ... syntax.
- Database path audit: frontend SQL plugin and native Rust commands resolve `studyflow.db` through the same Tauri `AppConfig` directory.

The official SQL plugin documentation is the source for SQLite's numbered `$#` parameter syntax and the `AppConfig` database path. Those integration details still require runtime confirmation after installing dependencies and building the desktop application.


## Focus data-integrity regression checks

- Node tests cover backup validation (absent vs malformed optional tables, invalid rows, marker survival), local-midnight/seven-day boundaries (midnight edges, UTC/local date difference, month/year boundaries, DST 23h/25h days, adjacent-window tiling), and focus session identity (pause/resume/recovery preservation, legacy state, fresh ID after reset), confirmation before Rescue/Discard replace a paused session (paused/recovered/running require it, idle does not), and the decided midnight rule: a session crossing local midnight counts entirely to its start day (asserted in both Node and SQLite tests; not split across days).
- SQLite smoke tests insert 150 completed sessions and verify aggregate accuracy beyond the 100-row history limit, exclusion of cancelled/incomplete/break/zero-elapsed sessions, today-boundary inclusion/exclusion, duplicate-insert protection without double task credit, and foreign-key rollback.
- Rust unit tests cover the atomic save transaction (insert+credit together, duplicate retry, no-task, zero elapsed, break/non-completed no credit, FK rollback and re-save) and restore-row validation.
- Physical-device testing has not been performed for these changes.
