# StudyFlow

StudyFlow is a local-first application for academic planning, tasks, focus sessions, habits, and study analytics — Windows desktop first, with an Android build from the same codebase.

> **Current status:** Windows releases and a debug-signed Android APK are built on GitHub Actions. This branch adds a redesigned Focus Room, eight original offline soundscapes including gentle piano, fireplace, wind, and night, a seven-day planning engine, and optional profile / service connections with native (Rust) Google sign-in and a real connectivity probe; see Actions for the latest tested build.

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
- Focus timer with pause/resume, selectable 25/40/50/60-minute focus presets, and local recovery state
- Focus Room ambient soundscapes (rain, ocean, forest, soft keys, gentle piano, fireplace, slow wind, and quiet night) synthesized locally with volume control; no streaming or downloaded music required
- Optional Google account profile sign-in using the system browser and PKCE, with the OAuth flow (including token exchange and profile lookup) handled in the Rust backend — the frontend never contacts Google or sees access tokens
- Profile & Connections page with a probed internet status (Online / network available but no internet / Offline), YouTube Music launch / saved playlist shortcut with validated, tracking-stripped URLs, and a Google Calendar browser shortcut (shortcut only — not synchronized)
- Habits and daily completion tracking
- Analytics from recorded focus sessions
- Dark and light themes
- JSON workspace backup and transactional restore
- Offline-first local SQLite storage

Google sign-in is for the local profile only in this release and requires the user's own Google Desktop OAuth Client ID; real sign-in has not yet been tested end to end. Academic records are not uploaded or synchronized. YouTube Music opens in the user’s browser; there is no official YouTube Music playback API in this app, and YouTube playback is not extracted or run in the background. Saved YouTube links are validated (HTTPS, exact YouTube hosts) and stripped of tracking parameters before storage. Google Calendar is a browser shortcut only — it is not synchronized with StudyFlow. Some wider product features are still planned, including Windows native notifications/tray/global shortcuts, AI integrations, ICS calendar import/export, cloud calendar sync, rotating timetable cycles, recurring tasks, and richer editing for every academic record. Ambient audio is synthesized locally and is not a catalog of licensed commercial songs. See `docs/TEST_REPORT.md` before treating any release as production-ready.

## Build on GitHub Actions (recommended)

You can build the Windows installer in GitHub Actions without installing Visual Studio or the MSVC linker on your own PC. Follow [docs/BUILD_WITH_GITHUB.md](docs/BUILD_WITH_GITHUB.md).

## Android

The same Tauri codebase builds for Android (minimum Android 7.0 / API 24). The **Build StudyFlow for Android** workflow (`.github/workflows/android-build.yml`) runs on pushes to `upgrade/**` branches and on manual dispatch, and uploads a `StudyFlow-Android-APK` artifact.

To install it on your phone:

1. Open the workflow run in GitHub Actions and download the **StudyFlow-Android-APK** artifact (a zip containing the `.apk`).
2. Copy the APK to your phone (or download it directly on the phone) and tap it.
3. Android will ask to allow installing unknown apps for your browser/file manager — allow it for this install, then confirm **Install**.

Notes and differences from Windows:

- The APK is **debug-signed** (installable for personal/sideload use, no Play Store). A public/Play release needs a release keystore owned by Mohamed; see the signing note at the top of the workflow file. Because debug builds share Android's debug key, reinstalling a newer debug APK over an older one works as an update.
- **Google sign-in is desktop-only for now.** The desktop flow uses a loopback redirect that mobile cannot deliver back to the app, so on Android the Connect action explains this instead of attempting sign-in. Everything else — planning, focus, habits, analytics, backup/restore, the connectivity indicator, and YouTube Music / Google Calendar browser shortcuts — works on Android, fully offline-first with the same local SQLite database.
- Data is **not synced** between Windows and Android; each device has its own local database. Use Settings → Workspace data backup/restore to move a workspace manually.
- **iOS is out of scope for now**: building for iOS requires macOS with Xcode, which the current CI does not provide.

To build the APK locally instead, install JDK 17, the Android SDK + NDK (set `ANDROID_HOME` and `NDK_HOME`), and the Rust Android targets (`rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`), then run `npm run tauri:android:build`. The generated Android project is committed at `src-tauri/gen/android`; only re-run `npm run tauri:android:init` if that folder is deleted (it regenerates defaults and would drop any hand edits).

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

The core app remains local-first and works without a Google account. Optional Google sign-in runs in the Rust backend and requests only basic profile information; StudyFlow does not upload academic records, and the frontend never receives access tokens. YouTube Music and Google Calendar open in the system browser; the Calendar card is a shortcut only and does not synchronize data. AI integration and cloud calendar synchronization are not part of this build.

## License

Private project. Third-party packages retain their own licenses. Review dependencies before redistribution.
