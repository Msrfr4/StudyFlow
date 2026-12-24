# StudyFlow

StudyFlow is a local-first Windows desktop application for academic planning, tasks, focus sessions, habits, and study analytics.

> **Current build status:** source project and core modules are present. The Windows installer has not yet been compiled in this Linux execution environment. See `docs/TEST_REPORT.md` and `docs/BUILD_PLAN.md` for exact validation status.

## Technology

- Tauri 2 desktop shell
- React + TypeScript frontend
- Rust native layer
- SQLite via the official Tauri SQL plugin
- Local deterministic study scheduling engine

## Workspace

The project is designed to live at `study/StudyFlow/`.

## Features in this build

- Dashboard with live task, subject, exam, and focus summaries
- Subject management and task create/edit/complete/delete, including expandable subtasks with add/toggle/delete
- Exam date tracking with chapter/topic preparation tracking
- Exam topics participate directly in daily scheduling and stay linked to their calendar blocks
- Weekly timetable entries
- Daily study planner with availability windows, busy-time exclusion, task priority, session splitting, breaks, and daily capacity limits
- Focus timer with pause/resume and local recovery state
- Habits and daily completion tracking
- Analytics from recorded focus sessions
- Dark and light themes
- JSON workspace backup and transactional restore
- Offline-first local SQLite storage

Some features in the wider product vision are not complete yet, including Windows native notifications/tray/global shortcuts, AI integrations, ICS calendar import/export, rotating timetable cycles, week navigation, recurring tasks, rich editing for every academic record, and multi-day exam preparation distribution. The current planner creates a one-day plan. See `docs/TEST_REPORT.md` before treating this as a production release.

## Build on GitHub Actions (recommended)

You can build the Windows installer in GitHub Actions without installing Visual Studio or the MSVC linker on your own PC. Follow [docs/BUILD_WITH_GITHUB.md](docs/BUILD_WITH_GITHUB.md).

## Development

Requirements:

- Node.js 20 or newer (Node 22 recommended)
- Current stable Rust toolchain (MSVC target on Windows)
- Windows: Microsoft C++ Build Tools with **Desktop development with C++**, plus Microsoft Edge WebView2
- npm

Install dependencies and start the desktop development shell:

```powershell
npm install
npm run tauri:dev
```

Build the frontend only:

```powershell
npm run build
```

Build the Windows installer (run this on Windows with the C++ desktop build tools and WebView2 available):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

The script copies the generated NSIS setup and, when present, the app executable into `releases/`. It checks that a setup file exists; still install and test it manually before distribution.

## Data location

The SQLite database is stored relative to Tauri's `AppConfig` directory for `com.studyflow.desktop`. On Windows, this is under the current user's roaming application data directory. The Rust scheduling and restore commands intentionally resolve that same directory so all components operate on one database file.

## Backup and restore

Open **Settings → Workspace data**. Export creates a versioned JSON snapshot. Restore validates the format, then replaces the current local workspace in a SQLite transaction. Export a fresh backup first if you need to preserve current records.

## Scheduling behavior

The scheduler is deterministic and runs locally. It ranks unfinished tasks using priority, due-date urgency, category, and remaining work; then places sessions only inside configured availability and outside supplied busy blocks. It respects the daily focus cap and reports work that could not fit. It does not silently move locked events.

## Privacy

The current core app has no account or server dependency. It does not require an AI API key. AI integration and cloud calendar synchronization are not part of this build.

## License

Private project. Third-party packages retain their own licenses. Review dependencies before redistribution.
