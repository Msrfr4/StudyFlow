# StudyFlow

StudyFlow is a local-first application for academic planning, tasks, focus sessions, habits, and study analytics — Windows desktop first, with an Android build from the same codebase.

> **Current status:** StudyFlow v0.5.0 remains the current app version. The `main` branch includes Flowtime, Energy Levels, Rescue Mode, preview-first missed-work replanning, and Planned Rest / Exception Day continuity. Windows x64 installer and Android ARM64 debug APK are built by GitHub Actions. The app is local-first and does not require Google sign-in. Focus and break timers play an in-app completion chime while the app audio context is active; guaranteed background/closed-app alarms are not included.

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
- Daily and seven-day study planner with availability windows, busy-time exclusion, task priority, session splitting, breaks, and daily capacity limits
- Rolling weekly planning that carries unfinished task and exam-topic time forward across days
- Atomic multi-day plan application that preserves manual and locked calendar blocks
- Focus timer with pause/resume, selectable 25/40/50/60-minute focus presets, open-ended Flowtime sessions, timestamp-based recovery, and an in-app completion chime for countdown modes (not a guaranteed background/closed-app alarm)
- Per-task Resume Points: save where you stopped from task details or Focus Room, see the latest stopping point on Dashboard, and keep notes in local backup/restore
- Focus Room Brain Dump: capture a thought without pausing the timer, then resolve it or convert it into a task from Dashboard
- Minimal Focus: hide navigation, backlog, soundscape controls, and analytics while keeping the active task, shared timer, Resume Point, and Brain Dump available; exit with the on-screen button or Esc on desktop
- Offline one-line Quick Capture on the Dashboard; understands Arabic and English task/date expressions, Arabic-Indic digits, weekdays, and asks AM/PM when a time is ambiguous
- Focus Room ambience & music player: eight locally synthesized soundscapes (rain, ocean, forest, soft keys, gentle piano, fireplace, slow wind, and quiet night) with stereo pink/brown noise, reverb and crossfades, plus your own uploaded music (Settings → My music; mp3/m4a/wav/ogg/flac/aac/webm up to 60 MB per file, stored on this device only in IndexedDB and not included in workspace backups) with seek, loop modes and a now-playing bar; no streaming required
- Profile & Connections page (no account required) with a probed internet status (Online / network available but no internet / Offline), YouTube Music launch / saved playlist shortcut with validated, tracking-stripped URLs, and a Google Calendar browser shortcut (shortcut only — not synchronized)
- Optional Gemini AI chat (bring your own API key) and a Focus Room translator; online-only, the key is kept in memory for the app session only and never saved to disk or backups
- Analytics from recorded focus sessions
- Study rhythm calendar with actual Study days, Planned Rest, Exception, Missed, Today open, and Upcoming states; rest/exception markers preserve streak continuity without adding study time
- Dark and light themes
- JSON workspace backup and transactional restore
- Offline-first local SQLite storage


## Version\n\nCurrent app version: **0.5.0 — Focus & Flow**. See [CHANGELOG.md](CHANGELOG.md) for shipped changes and [the test report](docs/TEST_REPORT.md) for CI verification and remaining manual checks.\n\n## Product direction

The next milestones are documented in:
- [Product requirements](docs/PRODUCT_REQUIREMENTS.md)
- [Technical roadmap](docs/TECHNICAL_ROADMAP.md)

These are plans, not claims that future features are already implemented.

## Build on GitHub Actions (recommended)

You can build the Windows installer in GitHub Actions without installing Visual Studio or the MSVC linker on your own PC. Follow [docs/BUILD_WITH_GITHUB.md](docs/BUILD_WITH_GITHUB.md).

## Android

The same Tauri codebase builds for Android (minimum Android 7.0 / API 24). The **Build StudyFlow for Android** workflow (`.github/workflows/android-build.yml`) runs for pull requests targeting `main`, pushes to `main` and `upgrade/**`, and manual dispatch. CI produces an ARM64 debug-signed APK and uploads it as the `StudyFlow-Android-APK` artifact. It targets 64-bit ARM phones; older 32-bit-only Android devices are not supported by this CI package.

To install it on your phone:

1. Open the workflow run in GitHub Actions and download the **StudyFlow-Android-APK** artifact (a zip containing the `.apk`).
2. Copy the APK to your phone (or download it directly on the phone) and tap it.
3. Android will ask to allow installing unknown apps for your browser/file manager — allow it for this install, then confirm **Install**.

Notes and differences from Windows:

- The APK is **debug-signed** (installable for personal/sideload use, no Play Store). A public/Play release needs a release keystore owned by Mohamed; see the signing note at the top of the workflow file. CI debug signing keys may differ between runs; updating over an older APK requires the same signing key. Back up your data before uninstalling.
- Data is **not synced** between Windows and Android; each device has its own local database. Use Settings → Workspace data backup/restore to move a workspace manually.
- **iOS is out of scope for now**: building for iOS requires macOS with Xcode, which the current CI does not provide.

To build the ARM64 APK locally, install JDK 17, the Android SDK + NDK (set `ANDROID_HOME` and `NDK_HOME`), and the Rust Android target (`rustup target add aarch64-linux-android`), then run `npm run tauri:android:build`. The generated Android Gradle project is created by `npm run tauri:android:init`; it is not committed, and the CI workflow initializes it automatically on each clean runner.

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

Build the Windows installer locally (run this on Windows with the C++ desktop build tools and WebView2 available):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-windows.ps1
```

The script copies the generated NSIS setup and, when present, the app executable into `releases/`. It checks that a setup file exists; still install and test it manually before distribution.

## Data location

The SQLite database is stored relative to Tauri's `AppConfig` directory for `com.studyflow.desktop` (the identifier is kept on Android too, where it becomes the application ID, so desktop update identity is unchanged). On Windows, this is under the current user's roaming application data directory; on Android it is inside the app's private internal storage. The Rust scheduling and restore commands intentionally resolve that same directory so all components operate on one database file.

## Backup and restore

Open **Settings → Workspace data**. Export creates a versioned JSON snapshot. Restore validates the format, then replaces the current local workspace in a SQLite transaction. Export a fresh backup first if you need to preserve current records.

## Scheduling behavior

The scheduler is deterministic and runs locally. It ranks unfinished tasks using priority, due-date urgency, category, and remaining work; then places sessions only inside configured availability and outside supplied busy blocks. It respects the daily focus cap and reports work that could not fit. It does not silently move locked events.

## Privacy

The core app remains local-first and does not require a Google account. Google OAuth sign-in has been removed. StudyFlow does not upload academic records by default. YouTube Music and Google Calendar open in the system browser; the Calendar card is a shortcut only and does not synchronize data. The optional Gemini AI chat/translator is opt-in and online-only: prompts go to Google Gemini with your own API key, which is held in memory only for the app session (never written to disk, SQLite, or backups; re-enter it after restarting). API usage may incur charges on your Google account. Only the most recent part of a conversation (last 20 messages / ~24k characters) is sent, to bound cost. Everything else works fully offline. Cloud calendar synchronization is not part of this build.

## License

Private project. Third-party packages retain their own licenses. Review dependencies before redistribution.
