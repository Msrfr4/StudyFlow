# Changelog

## Unreleased — Focus alerts and product roadmap

- Added a locally generated three-note completion chime for Focus and Break countdowns. It uses the Web Audio API and requires no downloaded audio; native background/closed-app notifications remain separate work.
- Added Dashboard Quick Capture: create tasks from one line offline, parse Arabic/English relative dates and weekdays, normalize Arabic-Indic digits, and request AM/PM clarification rather than guessing.
- Added product requirements and technical roadmap documents for v0.5.0–v0.8.0, including Quick Capture, Resume Points, Brain Dump, Minimal Focus, adaptive planning, Flowtime, rest days, optional AI providers, and a secure Muse Connector concept.
- Updated README and test report to distinguish current shipped behavior from planned capabilities and record the successful Windows/Android CI runs.

## Unreleased — Android target & CI

- Added an Android target (Tauri 2 mobile, minSdk 24 / Android 7.0+) from the same codebase, keeping the `com.studyflow.desktop` identifier. The Android GitHub Actions workflow builds an ARM64 debug-signed, sideloadable APK on pull requests to `main`, pushes to `main` / `upgrade/**`, and manual dispatch; it reclaims unused runner disk space and uploads `StudyFlow-Android-APK`. Release signing still needs Mohamed's own keystore; iOS remains out of scope (requires macOS/Xcode).
- Removed Google OAuth sign-in entirely from Windows and Android. Profile & Connections is account-free and provides only local-workspace information and browser shortcuts; no Google OAuth client, account, or token is required.
- Replaced the desktop-only `open` crate with `tauri-plugin-opener` (Rust-side only, no new frontend capability permission) so allowlisted YouTube / Google Calendar links open in the system browser on Android as well as Windows. Desktop behavior is unchanged.

## 0.4.0 — Native Google Sign-In, Connectivity Probe & More Soundscapes

- Moved the Google OAuth flow into the Rust backend (`google_connect`): PKCE, the loopback callback, the token exchange, and the profile lookup now happen natively, and the frontend never fetches Google endpoints or handles access tokens. Added matching `google_disconnect` and `google_connection_status` commands; the profile page restores a stored connection on launch and disconnect clears it.
- Replaced the `navigator.onLine`-only indicator with a real connectivity probe (`check_connectivity`, re-checked on network changes and every 60 seconds while the window is visible). The profile pill now distinguishes Online, "Network available, no internet", Offline, and Checking….
- Strengthened YouTube / YouTube Music URL validation: HTTPS only on exact allow-listed hosts, `www.youtube.com` canonicalized to `youtube.com`, tracking parameters (`si`, `feature`, `utm_*`, …) stripped while `list`/`v`/`t` are kept, and links with embedded credentials or non-443 ports rejected. Covered by new unit tests.
- Added three locally synthesized Focus Room soundscapes — fireplace (brown-noise rumble with random crackles), slow wind (band-passed noise with drifting filter), and quiet night (still air with pulsing crickets) — for eight profiles total.
- Relabeled the Google Calendar card "SHORTCUT ONLY — NOT SYNCHRONIZED" to be explicit that it opens the browser and does not sync calendar data.
- Note: real Google sign-in has not yet been tested end to end; it requires the user's own Google Desktop OAuth Client ID.

## 0.3.0 — Profile, Online Connections & Piano

- Added a dedicated Profile & Connections page with optional Google desktop OAuth sign-in using PKCE and a loopback callback.
- Added an internet availability indicator and a restricted external-browser launcher for trusted Google and YouTube destinations.
- Added YouTube Music and Google Calendar quick access, plus a locally saved YouTube playlist shortcut.
- Added a new locally synthesized gentle-piano soundscape to the Focus Room.
- Improved responsive sizing for smaller Windows screens and refined profile, avatar, and connection states.
- Kept academic data local; account sign-in stores profile details only and does not enable cloud sync.


## 0.2.0 — Focus Room & Weekly Planning

- Redesigned Focus Room with a layered timer presentation, animated activity states, and interactive duration presets.
- Added four locally generated soundscapes: rain on glass, quiet ocean, forest dusk, and original soft-key ambience.
- Added ambience playback controls, volume adjustment, remembered sound profile, and automatic audio cleanup when leaving Focus Room.
- Added a seven-day scheduling engine that carries remaining task and exam-topic effort forward between days.
- Added a day/week planning horizon selector and grouped weekly schedule review.
- Added transactional date-range plan application that replaces only unlocked generated blocks and preserves manual and locked events.
- Added automated weekly planner and ambient soundscape tests.
- Updated the Windows GitHub Actions workflow to validate builds on upgrade branches.

## 0.1.0 — Initial development build

- Created a clean Tauri 2 / React / TypeScript / Rust project.
- Added SQLite schema and versioned migrations.
- Added subject, task, exam, lecture, focus, habit, and planned-block persistence.
- Added deterministic daily scheduling engine and automated tests.
- Added dashboard, daily planner, calendar, tasks, subjects, exams, focus, habits, analytics, and settings views.
- Added task editing and subtask add/toggle/delete controls.
- Added timestamp-based focus checkpoints and recovery-gap handling with unit tests.
- Added exam-start cutoffs to prevent planning study blocks after an exam and preserved overdue tasks as schedulable recovery work.
- Added local JSON backup and native transactional restore command.
- Added Windows build script and release documentation.
