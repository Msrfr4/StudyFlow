# tauri-plugin-studyflow-service

Local Tauri plugin that owns StudyFlow's Android foreground service:
the ongoing focus-timer (id 7101) and media (id 7102) shade
notifications whose buttons work **without opening the app**.

- Rust (`src/lib.rs`, `src/mobile.rs`): snapshot/action models and the
  `StudyFlowService` handle. Driven from app Rust only — the default
  permission set grants nothing to the webview. Desktop is a no-op
  stub; the app links this crate Android-only.
- Kotlin (`android/`, namespace `com.studyflow.service`):
  `StudyFlowServicePlugin` (Tauri entry, `POST_NOTIFICATIONS` alias,
  durable-queue flush), `StudyFlowForegroundService`
  (`mediaPlayback|specialUse`, rendering, completion, platform
  MediaSession), `NotificationActionReceiver` (shade buttons),
  `ServiceStore` (persisted snapshots + durable timestamped action
  queue), `StudyFlowNotifications` (branded rendering).

Design, cancel semantics, Play-policy notes and honest limits:
`docs/ANDROID_FOCUS_NOTIFICATION.md` in the app repo.
