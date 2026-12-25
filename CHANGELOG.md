
# Changelog

## Unreleased — Product roadmap and focus alerts

- Added a locally generated three-note completion chime for Focus and Break countdowns. The sound is synthesized with the Web Audio API, requires no downloaded audio, and is independent of ambient soundscapes. It runs while the app audio context is active; native background/closed-app alerts are not claimed by this change.
- Added product and technical planning documents for v0.5.0–v0.8.0, covering Quick Capture, Resume Points, Brain Dump, Minimal Focus, native notifications, Flowtime, adaptive planning, rest days, weekly insights, optional AI providers, and a secure Muse Connector concept.
- Documented current limitations and release gates so planned features are not confused with shipped functionality.

## Unreleased — Android target & CI

- Added an Android target (Tauri 2 mobile, minSdk 24 / Android 7.0+) from the same codebase, keeping the com.studyflow.desktop identifier. The Android GitHub Actions workflow builds an ARM64 debug-signed, sideloadable APK on pull requests to main, pushes to main / upgrade/**, and manual dispatch; it reclaims unused runner disk space and uploads StudyFlow-Android-APK. Release signing still needs the owner's own keystore; iOS remains out of scope (requires macOS/Xcode).
- Removed Google OAuth sign-in entirely from Windows and Android. Profile & Connections is account-free and provides only local-workspace information and browser shortcuts; no Google OAuth client, account, or token is required.
- Replaced the desktop-only open crate with tauri-plugin-opener (Rust-side only, no new frontend capability permission) so allowlisted YouTube / Google Calendar links open in the system browser on Android as well as Windows. Desktop behavior is unchanged.

## 0.4.0 — Native Google Sign-In, Connectivity Probe & More Soundscapes

Historical release notes below describe earlier development history. Google OAuth was subsequently removed from the current product in the Unreleased Android/CI work above.

- Moved the Google OAuth flow into the Rust backend (google_connect): PKCE, loopback callback, token exchange, and profile lookup happen natively. Added google_disconnect and google_connection_status commands.
- Replaced the navigator.onLine-only indicator with a real connectivity probe, re-checked on network changes and periodically while the window is visible.
- Strengthened YouTube / YouTube Music URL validation: HTTPS only on allow-listed hosts, tracking parameters stripped, and unsafe embedded credentials/non-standard ports rejected.
- Added three locally synthesized Focus Room soundscapes — fireplace, slow wind, and quiet night — for eight profiles total.
- Relabeled the Google Calendar card to make clear that it opens the browser and does not sync calendar data.

## 0.3.0 — Profile, Online Connections & Piano

- Added a dedicated Profile & Connections page with an optional Google desktop OAuth sign-in flow (historical; removed from current product).
- Added an internet availability indicator and a restricted external-browser launcher for trusted Google and YouTube destinations.
- Added YouTube Music and Google Calendar quick access, plus a locally saved YouTube playlist shortcut.
- Added a locally synthesized gentle-piano soundscape.
- Improved responsive sizing for smaller Windows screens and refined profile, avatar, and connection states.

## 0.2.0 — Focus Room & Weekly Planning

- Redesigned Focus Room with a layered timer presentation, animated activity states, and interactive duration presets.
- Added locally generated soundscapes, ambience playback controls, volume adjustment, and remembered sound profile.
- Added seven-day scheduling that carries remaining task and exam-topic effort forward between days.
- Added transactional date-range plan application that replaces only unlocked generated blocks and preserves manual and locked events.
- Added automated weekly planner and ambient soundscape tests.

## 0.1.0 — Initial development build

- Created the Tauri 2 / React / TypeScript / Rust project.
- Added SQLite schema and versioned migrations.
- Added subject, task, exam, lecture, focus, habit, and planned-block persistence.
- Added deterministic scheduling engine and automated tests.
- Added dashboard, planner, calendar, tasks, subjects, exams, focus, habits, analytics, and settings views.
- Added timestamp-based focus checkpoints, recovery handling, and local JSON backup/restore.
