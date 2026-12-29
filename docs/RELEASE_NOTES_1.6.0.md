# StudyFlow 1.6.0 — release notes (draft for Mohamed to publish)

## Download
- Windows x64: `StudyFlow_1.6.0_x64-setup.exe` (NSIS, unsigned — SmartScreen: More info → Run anyway, only from official Releases)
- Installer size: roughly 75–85 MB (bundled offline translation models ~51 MB + yt-dlp ~23 MB + soundscapes ~4 MB)
- Android: paused, debug APK as-is

## What's new
- **Translator** replaces AI chat: English↔Arabic fully offline (Mozilla Bergamot), online quality fallback, 53 languages with downloadable offline packs, TTS, history/favorites/saved words, dictionary card. No API key.
- **Profile & full-palette themes**: name + picture via the top-right avatar or Settings (no sidebar profile card), app greets you by name, and 12 themes in Settings → Appearance that recolor **everything** — background, surfaces, text, borders, accent, and the dashboard banner — app-wide. Sidebar grouped Daily/Planning/Academic.
- **Focus**: session-length preference syncs with Focus Room, prominent Pause, auto-restart countdown with cancel, resizable mini timer/translator.
- **Music & ambience**: **My Music always first** in the Focus Room, then compact soundscapes labelled as real recordings; loop-all, external media controls, import audio from a YouTube link (tested working), playback position/queue remembered.
- **Data safety**: password-encrypted backups (AES-256-GCM + Argon2id), rotating auto-backups, native export, restore regression-tested.
- **Reliability**: external-review fixes (yt-dlp packaging/process safety, translator deadlines, backup tests), Windows CI with npm ci + Rust tests.

## Known limits
- In-app auto-update is built but **inactive** until signed artifacts + `latest.json` are published (see docs/AUTO_UPDATE.md). Update manually from Releases for now.
- Installer unsigned (no paid Windows signing).
- Android paused.

## Repo polish — manual steps for Mohamed
1. Publish Release v1.6.0 with the Windows installer artifact; paste these notes.
2. Repo description suggestion: "Offline-first Windows study companion: planner, focus room, translator (offline EN↔AR), statistics. Tauri + React + Rust + SQLite."
3. Topics suggestion: study, pomodoro, productivity, tauri, rust, react, sqlite, offline-first, translator, windows
4. Screenshots: unzip `StudyFlow-1.6.0-images.zip` and upload its 7 PNGs
   (`dashboard.png` Vampire full-palette dashboard, `focus-room.png`,
   `translator.png`, `themes.png`, `profile.png`, `statistics.png`,
   `social-preview.png`) into `docs/assets/` on GitHub (binary images
   cannot be pushed through the connector). Then set the social preview:
   Settings → General → Social preview → upload `social-preview.png`
   (1280×640, Vampire/Paper split).
5. Auto-update activation: add `TAURI_SIGNING_PRIVATE_KEY` secret (done), enable `createUpdaterArtifacts`, workflow publishes `latest.json` + `.sig` (docs/AUTO_UPDATE.md).
