# UI review status

The UI source uses a desktop-first layout with a persistent sidebar, compact top bar, reusable panels, clear hierarchy, dark and light themes, task rows, calendar views, focus console, and empty states.

A visual review of the running Tauri application has **not** been performed because dependencies could not be downloaded and the native desktop toolchain is absent. The CSS has source-level review only. Before release, inspect at minimum 1366×768 and 1920×1080, both themes, long task names, empty data, all modal forms, the task edit flow, and subtask delete controls.


## 0.3.0 source review

- Added a dedicated Profile & Connections route and a reachable avatar shortcut.
- Lowered the minimum desktop window dimensions to 920×650 and reduced the frontend minimum width to 900px.
- Added responsive profile cards, explicit connected / offline states, keyboard focus treatment, and reduced-motion support.
- Added an allow-listed HTTPS browser opener and Google OAuth loopback callback; the WebView CSP now permits only the Google identity endpoints required for the basic profile flow.
- Added YouTube Music playlist URL validation and Google Calendar quick access. These are browser shortcuts, not embedded playback or calendar synchronization.
- Preserved the SQLite local workspace and kept Google access tokens in memory only.

A live visual review of the native Windows window is still required before release. The source review does not substitute for checking the app at 920×650 and 1440×920, both themes, and the Google sign-in flow on a real Windows machine.

## 0.4.0 note

No new visual QA was performed for the 0.4.0 change (native Google sign-in, connectivity probe states, YouTube URL validation, fireplace/wind/night soundscapes, and the Calendar "SHORTCUT ONLY — NOT SYNCHRONIZED" label). The responsive layout and `prefers-reduced-motion` support noted in the 0.3.0 source review are already present and were not re-verified live; a visual check of the running Windows app — including the new connectivity pill states and soundscape tiles — is still required before release.

## Account-free update

Google sign-in has been removed from the interface and native commands. Windows and Android visual QA remains necessary. The profile page retains external music and calendar shortcuts.


## Current account-free state (0.4.0)

The Google OAuth notes above describe the historical 0.3.0 implementation and are superseded. Google sign-in and token handling have been removed from the current application on Windows and Android. The current Profile & Connections page contains local-workspace information, YouTube Music and Google Calendar browser shortcuts, and a connectivity indicator only. No live UI/device QA is implied by this source review.
