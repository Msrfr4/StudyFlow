**English** · [العربية](README.ar.md)

<p align="center">
  <img src="docs/assets/hero.png" alt="StudyFlow — calm focus, smart planning. Offline-first study companion for Windows, in English and Arabic" width="100%" />
</p>

**A study app that decides the next step for you — then gets out of the way.**

A deterministic planner, a calm focus room, and a built-in English ↔ Arabic
translator. No account, no cloud, no API key: your subjects, tasks, plans and
focus history live in a local database on your PC.

> *"What you cannot create, you do not understand."* — Richard Feynman.
> StudyFlow is built the same way: a planner you can read, a scheduler you
> can audit, and data that never leaves your machine.

**Explore:** [Plan](#plan-the-day-not-the-guilt) ·
[Focus Room](#a-focus-room-that-starts-itself) ·
[Translator](#a-translator-with-no-api-key) ·
[Arabic interface](#english-or-arabic--the-whole-app) ·
[Themes](#twelve-themes-one-identity) ·
[Statistics](#statistics-that-tell-the-truth) ·
[Install](#install) · [Under the hood](#under-the-hood) ·
[Status](#status) · [License](#license)

| ### 0 accounts | ### 53 languages | ### 12 themes |
| --- | --- | --- |
| Nothing to sign up for. Install it and study — the core works fully offline. | In the built-in translator. English ↔ Arabic works offline with bundled models; no API key, ever. | Full-palette themes that recolor the whole app, dark and light, applied instantly. |

<p align="center">
  <a href="https://github.com/Msrfr4/StudyFlow/releases"><img src="https://img.shields.io/github/v/release/Msrfr4/StudyFlow?label=latest&labelColor=232326&color=2ea88a" alt="Latest release" /></a>
  <a href="https://github.com/Msrfr4/StudyFlow/releases"><img src="https://img.shields.io/github/downloads/Msrfr4/StudyFlow/total?label=downloads&labelColor=232326&color=2ea88a" alt="Downloads" /></a>
  <img src="https://img.shields.io/badge/Windows_10%2F11-x64-232326?labelColor=232326&color=3d4444&logo=windows11&logoColor=white" alt="Windows 10/11 x64" />
  <a href="https://github.com/Msrfr4/StudyFlow/actions/workflows/windows-release.yml"><img src="https://github.com/Msrfr4/StudyFlow/actions/workflows/windows-release.yml/badge.svg" alt="Windows CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-232326?labelColor=232326&color=3d4444" alt="MIT license" /></a>
</p>

<p align="center">
  <a href="https://github.com/Msrfr4/StudyFlow/releases/latest"><img src="https://img.shields.io/badge/Download_for_Windows-2EA88A?style=for-the-badge&logo=windows11&logoColor=white" alt="Download for Windows" /></a>
</p>

<p align="center"><sub>Free and open source. The installer is unsigned, so SmartScreen may warn on first run — see <a href="#install">Install</a>.</sub></p>

| **Never asks "what now?"**<br/>The planner ranks your tasks and exam topics, fits them into your free hours, and proposes a day you approve. Missed work is replanned without shaming. | **Focus without friction**<br/>Open the Focus Room and your next task is already selected — from today's plan, in order. Real-recording soundscapes, your own music, and a floating mini timer. | **Yours, on your device**<br/>No account, no sync, no tracking. Local SQLite storage, plain or password-encrypted backups you control, MIT licensed. |
| --- | --- | --- |

## What it does

### Plan the day, not the guilt

Subjects, tasks with subtasks, and exams with topic-by-topic preparation
tracking. The deterministic scheduler proposes a daily and seven-day plan
inside your availability windows — respecting busy blocks, breaks and a
daily capacity cap — and waits for your approval. It never silently
overwrites locked or manually placed blocks, and whatever cannot fit is
reported, not dropped.

![StudyFlow dashboard](docs/assets/dashboard.jpg)

### A focus room that starts itself

25- and 60-minute presets, a custom duration, or open-ended Flowtime.
Today's next task is auto-selected from your generated plan (or today's tasks
in the order you created them); "See all tasks" opens the whole week.
Pause/resume survives restarts, auto-restart counts down with a cancel, and
floating mini windows keep the timer and translator on top while you work
in other apps.

**My Music comes first** in the ambience panel: your own audio files, or
audio imported from a YouTube link by the bundled yt-dlp — paste the link,
confirm the name, done. Below it, compact **real-recording soundscapes**
(rain, ocean, forest, piano, fireplace and more; credits in
[docs/SOUNDSCAPE_CREDITS.md](docs/SOUNDSCAPE_CREDITS.md)) that loop offline.

![StudyFlow Focus Room with My Music first and real-recording soundscapes](docs/assets/focus-room.jpg)

### A translator with no API key

Instant translation with language detection, text-to-speech, history,
favorites, saved words and a dictionary card. English ↔ Arabic runs
**fully offline** on bundled Mozilla Bergamot models; other languages
translate online, or offline after a one-click language pack download.
The same translator lives in the Focus Room and the floating mini window.

![StudyFlow translator](docs/assets/translator.jpg)

### English, or Arabic — the whole app

English by default. One switch in Settings → Language turns **every page,
dialog, toast and mini window** Arabic right-to-left, set in bundled
IBM Plex Sans Arabic — offline, no download. Your own subject and task
names are never translated; they stay exactly as you wrote them.
A guided tour introduces the app on first open and can be replayed anytime.

![StudyFlow dashboard in Arabic, full right-to-left](docs/assets/arabic-dashboard.jpg)

### Twelve themes, one identity

Deep Tide, Vampire, Fjord, Paper, Glacier, Charcoal, Ink, Sage, Espresso,
Obsidian, Carbon, Storm. Each theme recolors **everything** — background,
surfaces, text, borders, accent, dashboard banner and mini windows —
instantly, in Settings → Appearance. Your name and picture live behind the
top-right avatar; the app greets you by name.

![StudyFlow settings with My Music above Appearance](docs/assets/settings.jpg)

### Statistics that tell the truth

Daily and weekly totals, per-subject breakdowns, streaks that survive
planned rest days, an activity heatmap, and plain-language insights —
all computed from your recorded sessions, nothing estimated, nothing sent
anywhere.

![StudyFlow statistics in Arabic](docs/assets/statistics.jpg)

## Install

1. Download `StudyFlow_1.7.1_x64-setup.exe` from the
   [**latest release**](https://github.com/Msrfr4/StudyFlow/releases/latest).
2. Run it. Windows 10/11 (x64) with Microsoft Edge WebView2 (preinstalled
   on current Windows versions).
3. SmartScreen may show "Windows protected your PC" because the installer
   is **not Authenticode-signed** (no paid code-signing certificate). If you
   downloaded it from this repository's Releases page, choose
   **More info → Run anyway**. Only do this for builds you trust.

After that, StudyFlow updates itself: it checks GitHub Releases at most
once a day on launch, asks before installing, and only installs
signature-verified updates. You can also check manually in
Settings → Updates.

## Under the hood

- **Tauri 2 + React + TypeScript + Rust.** One codebase; Windows is the
  primary, actively developed platform.
- **SQLite, local-first.** Versioned migrations, parameterized queries,
  transactional backup restore with table/column allowlists. There is no
  sync layer — a backup file you move by hand is the only transfer path,
  plain JSON or AES-256-GCM + Argon2id encrypted.
- **Deterministic scheduler.** Pure, independently tested engine modules
  (`src/engine/`) for planning, focus timing, replanning, insights and
  translation — 368 automated tests, plus Rust backup regression tests
  (restore round-trip, invalid-backup rollback, wrong-password/tamper).
- **Bundled, not phoned home.** Bergamot translation models (~51 MB,
  SHA-256 verified at build), IBM Plex Sans Arabic, real-recording
  soundscapes and yt-dlp ship inside the installer (~82 MB total).

Build it yourself: Node 20+, stable Rust, Windows C++ Build Tools, then
`npm install && npm run tauri:build`. Details in
[docs/BUILD_WITH_GITHUB.md](docs/BUILD_WITH_GITHUB.md) and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Status

Honest version: **Windows is the supported platform** and 1.7.1 is the
current release. Android exists in the same codebase but development is
**paused** — no APK ships with current releases, and older debug APKs are
provided as-is. There is no sync and no account system, by design.
The installer is unsigned (SmartScreen warning above); in-app updates are
signature-verified. Privacy details — including when the translator uses
the online MyMemory service — are in [SECURITY.md](SECURITY.md) and
[docs/AUTO_UPDATE.md](docs/AUTO_UPDATE.md).

Contributions welcome: read [CONTRIBUTING.md](CONTRIBUTING.md) first.
Data integrity first, offline core stays offline.

## License

StudyFlow is released under the [MIT License](LICENSE). Third-party
components (Bergamot models, IBM Plex Sans Arabic, soundscapes, yt-dlp)
retain their own licenses; see `docs/SOUNDSCAPE_CREDITS.md` and
`docs/FONT_LICENSE.md`.
