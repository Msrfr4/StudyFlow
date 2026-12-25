# Test report — current development snapshot

## Current CI verification

The timer completion chime was added in PR #7 and merged into main as commit `2f926531f02e35ebd9237b47fd13f77d87e827f1`.

PR #9 added offline Quick Capture and was merged into main as commit `37f77d25ed7441b887134c9a30c117d9055935b5`. Both PR #9 workflows passed all 45 Node tests; the Windows run also passed the SQLite smoke test.



| Platform | Workflow run | Result | Artifact |
|---|---:|---|---|
| Windows x64 | [51740517570](https://github.com/Msrfr4/StudyFlow/actions/runs/51740517570) | PASS — tests, SQLite smoke check, Tauri/NSIS build, output verification, upload | `StudyFlow-Windows-x64` |
| Android ARM64 | [51740517651](https://github.com/Msrfr4/StudyFlow/actions/runs/51740517651) | PASS — tests, Android project init, ARM64 debug APK build, output verification, upload | `StudyFlow-Android-APK` |
| Windows x64 | [51782715335](https://github.com/Msrfr4/StudyFlow/actions/runs/51782715335) | PASS — 45/45 tests, SQLite smoke check, Tauri/NSIS build, output verification, upload | `StudyFlow-Windows-x64` |
| Android ARM64 | [51782715312](https://github.com/Msrfr4/StudyFlow/actions/runs/51782715312) | PASS — 45/45 tests, Android project init, ARM64 debug APK build, output verification, upload | `StudyFlow-Android-APK` |

The PR workflows produced CI artifacts (Windows x64 installer/executable and Android ARM64 debug APK). These are not evidence of physical-device installation or complete manual UI QA. A post-merge push build was also triggered; check the latest GitHub Actions status before preparing a release.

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
| SQLite migrations v1 + v2 | PASS | Both schema migrations applied successfully in Python SQLite |
| Exam-topic foreign-key behavior | PASS | Deleting an exam topic clears its optional planned-block reference (`ON DELETE SET NULL`) |
| Subtask persistence and cascade | PASS | Subtasks can be stored/toggled; deleting a parent task cascades to its subtasks |
| SQLite constraints and seed settings | PASS | Default settings exist and invalid task status is rejected |
| TypeScript/TSX syntax transpilation | PASS | Source parsed through the installed global TypeScript compiler |
| Temporary-stub strict type-check | PASS | Local source passed strict checking against temporary host declarations; this is not equivalent to real dependency typings |
| Project configuration JSON | PASS | Package, TypeScript, Tauri, and capability JSON files parsed successfully |

The Node test suite contains **45 passing tests** (`node --test tests/*.test.mjs`), including 14 Quick Capture parser tests and the timer-alert tests. PR #9 confirmed 45/45 pass on both Windows and Android. The SQLite smoke checks were executed separately using Python's built-in SQLite driver.

## Manual checks still outstanding

- Install and launch the Windows installer on a real Windows desktop; verify first launch, local database persistence, and uninstall/update behavior.
- Install the Android debug APK on a physical ARM64 phone; verify first launch, database persistence, navigation, and timer behavior.
- Test Windows sleep/resume, minimized-window timing, native notifications, and packaged-app lifecycle.
- Test Android foreground/background, screen lock, notification permission, battery optimization, force-stop, and timer delivery.
- Perform live visual inspection at 1366×768 and 1920×1080, both themes, and common Android phone sizes.
- Exercise the Rust backup restore and generated-plan transaction through the packaged Tauri runtime (CI compiles them, but the smoke suite does not cover every runtime path).

## Current implementation limitations

- Native Windows notifications, system tray, global shortcuts, and startup integration are not implemented.
- The in-app completion chime is implemented; guaranteed background/closed-app notifications are not.
- AI provider integration, Muse Connector/MCP remote control, and Google Calendar sync are not implemented.
- Resume Points, Brain Dump, Flowtime, energy-aware ranking, Rescue Mode, rest days, and automated missed-task replanning are not implemented.
- ICS import/export is not implemented in this build.
- The planner currently generates one selected day's plan; multi-day exam revision distribution and a full weekly auto-planner remain future work.
- Task create/edit/delete and subtask add/toggle/delete are implemented. Rich recurring tasks, tags, and full task history are not implemented.
- Subject and exam records can be created and removed where supported by the UI; full edit workflows for every academic record are not yet present.
- The calendar currently shows the current week and recurring weekly lectures; week navigation and rotating A/B cycles are not implemented.
- Analytics are based on recorded sessions and task records, with daily and subject summaries; a full monthly reporting suite is not present.

## Release status

**Development build with successful CI packaging; physical-device/manual runtime verification remains outstanding.** Do not describe the app as a fully manually verified release until the outstanding platform checks above are completed.

## Earlier baseline regression checks (before Quick Capture)

- Earlier baseline Node suite rerun under `TZ=UTC`: 15/15 PASS.
- Earlier baseline Node suite rerun under `TZ=Africa/Cairo`: 15/15 PASS.
- Earlier baseline Node suite rerun under `TZ=America/Los_Angeles`: 15/15 PASS.
- Temporary-stub strict TypeScript/TSX check rerun after the SQL query updates: PASS. This remains a source-level check only, not a substitute for compiling against the real installed package declarations.
- Tauri SQL query binding audit: frontend SQLite statements use the plugin's numbered `$1`, `$2`, ... binding syntax; Rust `rusqlite` commands use their own numbered `?1`, `?2`, ... syntax.
- Database path audit: frontend SQL plugin and native Rust commands resolve `studyflow.db` through the same Tauri `AppConfig` directory.

The official SQL plugin documentation is the source for SQLite's numbered `$#` parameter syntax and the `AppConfig` database path. Those integration details still require runtime confirmation after installing dependencies and building the desktop application.
