# Build plan and current status

| Phase | Scope | Status |
|---|---|---|
| 0 | Workspace and environment audit | Completed; Linux/runtime and missing toolchain blockers documented |
| 1 | Product research and scope | Initial research and feature decisions documented; broad competitor usability testing remains future validation |
| 2 | Tauri/React/Rust foundation and SQLite schema | Source created; real dependency/native compilation is blocked in this environment |
| 3 | Core academic UI and persistence | Source implemented for subjects, tasks with editing, subtasks, exams/topics, lectures, habits, focus sessions, and planned blocks |
| 4 | Deterministic daily scheduler | Implemented and covered by unit tests; includes exam topics and virtual preparation estimates |
| 5 | Focus timer and session tracking | Timestamp-based helper and checkpoint/recovery tests pass; real Windows minimize/sleep behavior still needs desktop QA |
| 6 | Analytics, themes, backup and restore | Frontend/backend source implemented; restore and plan transactions await Rust compilation/runtime QA |
| 7 | Native Windows integrations | Deferred: notifications, tray, global shortcuts, startup integration |
| 8 | AI and external calendar integrations | Deferred: AI provider, Google Calendar, and ICS import/export |
| 9 | End-to-end QA and visual review | Node tests, SQLite smoke tests, JSON validation, and temporary-stub strict type-check passed; actual desktop UI is not available here |
| 10 | Windows installer and release | Blocked by missing Rust/Tauri toolchain and timed-out npm dependency installation |

## Next required step on a Windows development machine

Install Node.js 22, the current stable Rust MSVC toolchain, Microsoft C++ Build Tools with the **Desktop development with C++** workload, and Microsoft Edge WebView2. Then run:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

Resolve any real compiler/package errors, install the generated setup, then perform the manual checks in `TEST_REPORT.md`. Do not describe the installer as released until those checks pass.
