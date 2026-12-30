<p align="center">
  <img src="assets/studyflow-logo.png" alt="StudyFlow logo" width="120" />
</p>

<h1 align="center">StudyFlow</h1>

<p align="center">
  <strong>Calm focus, smart planning — offline-first study companion for Windows</strong>
</p>

<p align="center">
  <a href="https://github.com/Msrfr4/StudyFlow/actions/workflows/windows-release.yml"><img src="https://github.com/Msrfr4/StudyFlow/actions/workflows/windows-release.yml/badge.svg" alt="Windows CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/Rust-stable-DEA584?logo=rust&logoColor=black" alt="Rust" />
  <img src="https://img.shields.io/badge/SQLite-local--first-003B57?logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/platform-Windows%20(primary)-lightgrey" alt="Windows primary platform" />
</p>

<p align="center">
  <a href="#screenshots">Screenshots</a> ·
  <a href="#features">Features</a> ·
  <a href="#download">Download</a> ·
  <a href="#build-from-source">Build from source</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#contributing">Contributing</a> ·
  <a href="#license">License</a>
</p>

---

StudyFlow helps you decide what to study, start without friction, and see your
progress add up. It combines a deterministic study planner, a calm focus room,
and honest statistics in one app — with your data stored locally in SQLite, so
the core experience works fully offline and needs no account.

**Windows is the primary, actively developed platform.** The same codebase
(Tauri 2 + React + TypeScript + Rust) can also build an Android app, but
**Android development is currently paused**: the existing debug-signed APK
may lag behind the Windows release, is not distributed through the Play
Store, and receives no feature or support commitment until work resumes.

There is **no sync** — no account, no cloud, no automatic transfer between
devices. Each installation keeps its own local database. The only way to
move a workspace is manually, with the built-in backup/restore (plain JSON,
or password-encrypted); restoring replaces the destination workspace, it
does not merge two workspaces.

## Screenshots

| Dashboard — Vampire theme (full palette) | Focus Room — My Music first |
| --- | --- |
| ![StudyFlow dashboard in the Vampire theme](docs/assets/dashboard.png) | ![StudyFlow focus room with My Music first and compact real-recording soundscapes](docs/assets/focus-room.png) |

| Translator | Themes — Settings → Appearance |
| --- | --- |
| ![StudyFlow translator](docs/assets/translator.png) | ![StudyFlow theme picker](docs/assets/themes.png) |

| Statistics | Profile — in Settings (top-right avatar) |
| --- | --- |
| ![StudyFlow statistics](docs/assets/statistics.png) | ![StudyFlow profile in Settings](docs/assets/profile.png) |

| Arabic interface — full RTL, IBM Plex Sans Arabic | Android — Focus (paused platform) |
| --- | --- |
| ![StudyFlow dashboard in Arabic right-to-left](docs/assets/arabic-dashboard.png) | ![StudyFlow focus on Android](docs/assets/mobile-focus.png) |

Themes recolor **everything** — background, surfaces, text, borders, and
accent, app-wide, and the dashboard banner follows the theme (the Vampire
dashboard above and the light Paper theme are the same screen, fully
re-paletted). There is no profile card in the sidebar: your profile lives
behind the top-right avatar and in Settings.

## Features

| Area | What you get |
| --- | --- |
| **Focus** | 25-minute and 60-minute presets plus a custom duration; open-ended Flowtime sessions; pause/resume with timestamp-based recovery after a restart; a minimal focus mode; resume points and a brain-dump capture so interruptions don't lose your place. On Windows, floating mini windows keep the timer and controls visible while you work in other apps. On Android (paused, see above), a persistent notification shows the running session and lets you control it from the background. A guided spotlight tour introduces the main screens on first run. |
| **Ambience** | **My Music always comes first** in the Focus Room ambience panel — play your own audio files from inside the focus room, stored on-device only, or import audio from a YouTube link (paste the link; the bundled yt-dlp downloads the audio track into your library — tested working in 1.6.1). Below it, compact **real-recording soundscapes** (labelled as real recordings in the app: rain, ocean, forest, piano, fireplace, and more; credits in `docs/SOUNDSCAPE_CREDITS.md`) with crossfades — no streaming required. |
| **Plan** | Subjects, tasks with subtasks, and exams with chapter/topic preparation tracking. A deterministic, explainable scheduler proposes a daily and seven-day plan inside your availability windows, respecting busy blocks, breaks, and a daily capacity cap. It proposes and waits for your approval — it never silently overwrites locked or manually placed blocks, and missed work is replanned without shaming. |
| **Insights** | Statistics built from your recorded focus sessions: daily and weekly totals, streaks and planned-rest/exception days that preserve continuity, per-subject breakdowns, an activity heatmap, and plain-language insights into your study rhythm. |
| **Translator** | Instant translation with language detection, listening (text-to-speech), history, favorites, saved words, and an English dictionary card for single words. English ↔ Arabic works fully offline with bundled Mozilla Bergamot models; other languages translate online, or offline after downloading a language pack. The same translator lives in the Focus Room and the floating mini window. No API key needed. |
| **Language** | English by default, with a full Arabic interface in Settings → Language: every page, dialog, toast and mini window switches to Arabic right-to-left instantly, set in bundled IBM Plex Sans Arabic (400/500/600/700, offline). The choice persists and travels in backups. A guided app tour runs on first open and can be replayed from Settings. |
| **Personalization** | Profile name and picture via the **top-right avatar** or Settings (there is no sidebar profile card); the app greets you by name. Twelve **full-palette themes** in Settings → Appearance (dark and light): each one recolors background, surfaces, text, borders, and accent across the whole app — dashboard banner and mini windows included — applied instantly. Sidebar grouped by daily use: Daily / Planning / Academic. |
| **Updates** | In-app auto-update (launch check at most once a day + Settings → Updates): signed installer + `latest.json` published with each release from 1.6.1, asks before installing. |
| **Privacy & data** | Offline-first local SQLite storage; no account and no sign-in required. Export a versioned JSON workspace backup — plain, or password-encrypted with AES-256-GCM + Argon2id — and restore it transactionally from Settings. Dark and light themes. |

## Download

Grab the latest build from the
[**Releases**](https://github.com/Msrfr4/StudyFlow/releases) page.

### Windows (x64)

Download the NSIS installer (`StudyFlow_1.7.1_x64-setup.exe`) and run it.

> **SmartScreen note:** the installer is currently **unsigned**, so Windows
> SmartScreen may show a "Windows protected your PC" prompt. If you downloaded
> the installer from this repository's Releases page, choose **More info →
> Run anyway**. Only do this for builds you trust and obtained from the
> official Releases page.

Requires Windows 10/11 (x64) with Microsoft Edge WebView2 (preinstalled on
current Windows versions).

### Android (ARM64) — paused

Android development is paused and **no APK is published with the current
1.7.1 release** — Windows is the supported download above. Older debug
APKs may exist in earlier releases or as **Build StudyFlow for Android**
workflow artifacts; they are provided as-is, may not match the current
Windows version, and are not a supported install path.

> **Signing note:** the APK is **debug-signed** for personal/sideload use and
> is not distributed through the Play Store. Because CI debug signing keys may
> differ between builds, updating over an older APK can require uninstalling
> first — export a workspace backup before uninstalling so you can restore
> your data afterwards.

## Build from source

### Prerequisites

- Node.js 20 or newer (Node 22 recommended) and npm
- Current stable Rust toolchain
- **Windows:** Microsoft C++ Build Tools with *Desktop development with C++*,
  plus Microsoft Edge WebView2
- **Android (paused):** JDK 17, Android SDK + NDK (`ANDROID_HOME` /
  `NDK_HOME` set), and the Rust Android target:
  `rustup target add aarch64-linux-android`

### Run in development

```bash
npm install
npm run tauri:dev
```

### Build

```bash
# Frontend only
npm run build

# Windows installer (NSIS)
npm run tauri:build

# Android APK (debug-signed, ARM64; platform paused)
npm run tauri:android:init   # first time only — generates the Gradle project
npm run tauri:android:build
```

`npm run build` first runs `scripts/fetch-bergamot.mjs`, which downloads
the bundled English ↔ Arabic offline translation models (~51 MB gzipped,
pinned and SHA-256 verified) into `public/bergamot/`; repeat builds reuse
the verified copies, so only the first build needs the network for them.
For `tauri:dev`, run `npm run fetch:bergamot` once so offline translation
works in development too.

The generated Android Gradle project (`src-tauri/gen/android`) is not
committed; CI initializes it on each clean runner. You can also build in
GitHub Actions without a local toolchain — see
[docs/BUILD_WITH_GITHUB.md](docs/BUILD_WITH_GITHUB.md).

### Tests

```bash
npm test
# Rust unit + backup regression tests (restore round-trip, invalid-backup
# rollback, encrypted-backup wrong-password/tamper)
cargo test --manifest-path src-tauri/Cargo.toml
python tests/sqlite_smoke_test.py
```

## Architecture

StudyFlow is a single Tauri 2 application:

- **Frontend** — React + TypeScript (`src/`). Presentation and interaction
  state, plus pure, independently testable engine modules (`src/engine/`) for
  scheduling, focus timing, replanning, insights, soundscapes, and
  translation. Engine logic is covered by Node's built-in test runner (`tests/`).
- **Native layer** — Rust (`src-tauri/`). Registers the SQL plugin and its
  versioned schema migrations, and provides native commands such as
  transactional backup restore (with hardcoded table/column allowlists) and
  platform notification support. A small Tauri plugin crate
  (`crates/tauri-plugin-studyflow-service`) backs the Android background focus
  notification (Android is paused; the crate is kept building, not extended).
- **Storage** — SQLite via the official Tauri SQL plugin, stored in Tauri's
  app-config directory for `com.studyflow.desktop` (roaming app data on
  Windows; private internal storage on the paused Android build). There is
  no sync layer: installations never exchange data automatically, and a
  backup file moved by hand is the only transfer path. All queries are
  parameterized.
- **Scheduler** — deterministic and local: it ranks unfinished tasks and exam
  topics by priority, urgency, and remaining work, places sessions only inside
  configured availability and outside busy blocks, respects the daily focus
  cap, and reports whatever could not fit instead of dropping it silently.

More detail lives in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Privacy

- **Local-first by design.** Subjects, tasks, plans, and focus history live in
  a SQLite database on your device. StudyFlow does not upload your academic
  records, and the core app needs no account and no internet connection.
- **Translator.** English ↔ Arabic translation runs on-device with bundled
  Mozilla Bergamot models. When you are online, other languages (and
  English ↔ Arabic, for quality) may be sent to the MyMemory translation
  service; if that is unreachable, translation falls back to the offline
  models silently. Downloadable offline language packs come from Mozilla's
  model registry and are stored on-device. Translation history, favorites,
  and saved words stay in local storage and are not part of workspace
  backups.
- **Your music stays yours.** Audio files you add under *My music* are stored
  on-device only and are not included in workspace backups.
- **Backups are files you control.** Export produces a JSON snapshot you can
  store or move however you like; restore validates it and replaces the local
  workspace in a single transaction. You can also export an **encrypted
  backup**: the same snapshot wrapped in AES-256-GCM, with the key derived
  from your password by Argon2id (19 MiB, 2 iterations) and a fresh random
  salt and nonce per file. The password is never stored, and there is no
  recovery if you forget it — a wrong password, or any tampering with the
  file, fails decryption. Plain backups from earlier versions still import
  unchanged.
- **Auto-update:** the Tauri updater checks GitHub Releases at most once a
  day on launch (and from Settings → Updates) and only downloads/installs
  a signed update after you confirm "Update now"; choosing "Later" just
  dismisses the prompt, and no study data is sent. From 1.6.1 the release
  workflow publishes the signed installer, its `.sig`, and `latest.json`
  (see [docs/AUTO_UPDATE.md](docs/AUTO_UPDATE.md)). The Windows installer
  itself is still **not Authenticode-signed** (no paid code-signing
  certificate), so SmartScreen may warn for manual installs — see the
  note under Download.

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.

## Contributing

Contributions are welcome — bug reports, feature ideas, and pull requests.
Please read [CONTRIBUTING.md](CONTRIBUTING.md) first: it covers setup, tests,
and the project's ground rules (data integrity first, offline core stays
offline, no secrets in commits).

## License

StudyFlow is released under the [MIT License](LICENSE). Third-party packages
retain their own licenses.
