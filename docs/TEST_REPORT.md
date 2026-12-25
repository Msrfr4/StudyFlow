
# Test report — current development snapshot

## Current CI verification

The timer completion chime was added in PR #7 and merged into main as commit 2f926531f02e35ebd9237b47fd13f77d87e827f1.

| Platform | Workflow run | Result | Artifact |
|---|---:|---|---|
| Windows x64 | [51740517570](https://github.com/Msrfr4/StudyFlow/actions/runs/51740517570) | PASS — tests, SQLite smoke check, Tauri/NSIS build, output verification, upload | StudyFlow-Windows-x64 |
| Android ARM64 | [51740517651](https://github.com/Msrfr4/StudyFlow/actions/runs/51740517651) | PASS — tests, Android project init, ARM64 debug APK build, output verification, upload | StudyFlow-Android-APK |

The PR workflows produced artifacts (Windows x64 installer/executable and Android ARM64 debug APK). These are CI build artifacts, not evidence of physical-device installation or a complete manual UI test. A post-merge push build was also triggered; check GitHub Actions for the latest run before preparing a release.

## Executed checks

| Test | Result | Notes |
|---|---|---|
| Scheduler priority ordering | PASS | Near deadline + assignment category materially increases task score |
| Scheduler respects availability | PASS | Proposed blocks remain inside configured time window |
| Scheduler avoids fixed busy time | PASS | No proposed study or break block overlaps supplied fixed event |
| Scheduler respects daily capacity | PASS | A 500-minute task with a 120-minute cap produces 120 scheduled minutes and 380 unscheduled minutes |
| Completed tasks excluded | PASS | Completed work produces no proposals |
| Exam topics enter scheduler | PASS | An unfinished topic produces a study block linked by exam_topic_id |
| Completed exam topics excluded | PASS | Completed topics are not scheduled |
| Exams without chapters | PASS | Exam preparation estimate is represented as a virtual general-preparation item |
| Same-day exam cutoff | PASS | Preparation blocks stop at exam start and are not placed afterward |
| Overdue-task recovery | PASS | Overdue tasks remain eligible for current-day recovery |
| Focus elapsed-time calculation | PASS | Duration is timestamp-based and capped at target |
| Focus checkpoint behavior | PASS | Checkpoints preserve verified elapsed time and restart live interval |
| Short focus recovery gap | PASS | Short gap after checkpoint is included in recovered elapsed time |
| Long focus recovery gap | PASS | Long unverified gap is not counted and is surfaced for review |
| Focus target cap | PASS | Elapsed time never exceeds configured target |
| Timer alert unavailable-audio fallback | PASS | Alert helper safely returns when audio is unavailable |
| Timer alert chime scheduling | PASS | Three notes are scheduled with bounded attack/release timing |
| SQLite migrations v1 + v2 | PASS | Both migrations applied in Python SQLite smoke test |
| Exam-topic foreign-key behavior | PASS | Deleting topic clears optional planned-block reference |
| Subtask persistence and cascade | PASS | Subtasks persist/toggle; deleting a parent task cascades |
| SQLite constraints and seed settings | PASS | Default settings exist and invalid task status is rejected |
| TypeScript/TSX syntax transpilation | PASS | Source parsed through installed TypeScript compiler |
| Project configuration JSON | PASS | Package, TypeScript, Tauri, and capability JSON parsed |

The Node test suite includes the timer-alert tests in addition to the previous 15 tests (17 tests total). CI ran npm test successfully on both Windows and Android workflows. SQLite smoke checks run separately with Python's built-in SQLite driver.

## Manual checks still outstanding

- Install and launch the Windows installer on a real Windows desktop; verify first launch, local DB persistence, and uninstall/update behavior.
- Install the Android debug APK on a physical ARM64 phone; verify first launch, database persistence, navigation, and timer behavior.
- Test Windows sleep/resume, minimized-window timing, native notifications, and packaged-app lifecycle.
- Test Android foreground/background, screen lock, notification permission, battery optimization, force-stop, and timer delivery.
- Perform live visual inspection at 1366×768 and 1920×1080, both themes, and common Android phone sizes.
- Exercise Rust backup restore and generated-plan transaction through the packaged Tauri runtime (CI compiles them, but smoke tests do not cover every runtime path).

## Current implementation limitations

- Native Windows notifications, system tray, global shortcuts, and startup integration are not implemented.
- In-app completion chime is implemented; guaranteed background/closed-app notifications are not.
- AI provider integration, Muse Connector/MCP remote control, and Google Calendar sync are not implemented.
- Quick Capture, Resume Points, Brain Dump, Flowtime, energy-aware ranking, Rescue Mode, rest days, and automatic missed-task replanning are not implemented.
- ICS import/export is not implemented.
- Monthly planning and advanced recurring/rotating schedules are not implemented.
- Rich recurring tasks, tags, and full task history are not implemented.
- Full edit workflows for every academic record are not present.
- Analytics are based on recorded sessions and task records; a full monthly reporting suite is not present.

## Release status

**Development build with successful CI packaging; physical-device/manual runtime verification remains outstanding.** Do not describe the app as a fully manually verified release until the outstanding platform checks are completed.
