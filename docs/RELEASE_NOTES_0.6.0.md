# StudyFlow 0.6.0 — release notes (draft for Mohamed to publish)

## Download
- Windows x64: `StudyFlow_0.6.0_x64-setup.exe` (NSIS, unsigned — SmartScreen: More info → Run anyway, only from official Releases)
- Installer size: roughly 75–85 MB (bundled offline translation models ~51 MB + yt-dlp ~23 MB + soundscapes ~4 MB)
- Android: paused, debug APK as-is

## What's new
- **Translator** replaces AI chat: English↔Arabic fully offline (Mozilla Bergamot), online quality fallback, 53 languages with downloadable offline packs, TTS, history/favorites/saved words, dictionary card. No API key.
- **Profile & themes**: name + picture (top-right), app greets you by name, 12 themes in Settings, sidebar Daily/Planning/Academic.
- **Focus**: session-length preference syncs with Focus Room, prominent Pause, auto-restart countdown with cancel, resizable mini timer/translator.
- **Music & ambience**: real-recording soundscapes, My Music first, loop-all, external media controls, import audio from a YouTube link, playback position/queue remembered.
- **Data safety**: password-encrypted backups (AES-256-GCM + Argon2id), rotating auto-backups, native export, restore regression-tested.
- **Reliability**: external-review fixes (yt-dlp packaging/process safety, translator deadlines, backup tests), Windows CI with npm ci + Rust tests.

## Known limits
- In-app auto-update is built but **inactive** until signed artifacts + `latest.json` are published (see docs/AUTO_UPDATE.md). Update manually from Releases for now.
- Installer unsigned (no paid Windows signing).
- Android paused.

## Repo polish — manual steps for Mohamed
1. Publish Release v0.6.0 with the Windows installer artifact; paste these notes.
2. Repo description suggestion: "Offline-first Windows study companion: planner, focus room, translator (offline EN↔AR), statistics. Tauri + React + Rust + SQLite."
3. Topics suggestion: study, pomodoro, productivity, tauri, rust, react, sqlite, offline-first, translator, windows
4. Social preview: Settings → General → Social preview → upload `docs/assets/social-preview.png` (1280×640).
5. Auto-update activation: add `TAURI_SIGNING_PRIVATE_KEY` secret (done), enable `createUpdaterArtifacts`, workflow publishes `latest.json` + `.sig` (docs/AUTO_UPDATE.md).
