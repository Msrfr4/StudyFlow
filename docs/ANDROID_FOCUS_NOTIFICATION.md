# Android focus/media notifications with background controls

When a focus session starts (or ambience/music plays) on Android,
StudyFlow posts **ongoing notifications** in the shade and keeps them
mirrored until the session/playback ends. Their buttons work
**without opening the app**:

- **Timer (id 7101, channel `focus-timer`):** Pause/Resume (whichever
  applies), Finish, Cancel.
- **Media (id 7102, channel `ambience`):** Previous, Play/Pause, Next,
  Stop (skip buttons only when there is somewhere to skip to).
- Tapping a notification **body** opens the app on the Focus Room.
- **Branding:** StudyFlow timer small icon (`ic_stat_studyflow`), app
  icon as the large icon, mint accent (`#8BD7B5`, the app's `--mint`).
- **Title/body:** task title (or `<Mode> · StudyFlow`) and mode +
  state for the timer; track/soundscape title and state for media.
- **Remaining time:** an Android chronometer (`setWhen` +
  `setUsesChronometer` + `setChronometerCountDown`) anchored to the
  session's wall-clock end instant, so the shade counts down by itself
  with no per-second updates. Flowtime counts up instead. Paused and
  complete sessions show the frozen time in the body.

## How a background tap flows

1. Buttons are explicit broadcast `PendingIntent`s
   (`FLAG_IMMUTABLE`) to a manifest receiver
   (`NotificationActionReceiver`, `exported=false`). No activity is
   started; the app does not come to the foreground.
2. The receiver applies the tap to the **persisted Kotlin snapshot**
   immediately (SharedPreferences via `ServiceStore`): pause freezes
   elapsed/remaining, resume re-anchors the chronometer, finish/cancel
   remove the timer notification (and stop the service if no media
   remains), media flips Playing/Paused or clears on stop. The shade
   therefore reflects the tap instantly, even if the webview is frozen
   or the process was dead.
3. The tap is also enqueued as a **durable timestamped action**
   `{id, action, source, timestampMs, sessionId}` (capped, deduped)
   and fired as a plugin event if Rust is listening. Rust routes it
   into the existing pending queues and emits
   `focus-notification-action` / `media-notification-action` to the
   main window; the plugin flushes the durable queue on load and on
   listener registration, and Rust/JS dedupe by action id, so each tap
   applies exactly once.
4. JS applies the action to the real timer/player **as of the tap
   timestamp**: pause freezes elapsed at the tap, resume anchors
   `startedAt` at the tap, finish saves exactly the time up to the tap
   (with `ended_at` = tap time). A `sessionId` from a previous session
   is rejected by the pure decider, so a stale tap can never act on the
   wrong session. Draining the pending queue acknowledges the durable
   actions.
5. A stale JS sync cannot overwrite background-applied state: while
   unacknowledged actions are queued, Rust refuses snapshot syncs
   (`pending-actions`) until JS drains and re-syncs the new state.

## Cancel semantics (decision)

Shade **Cancel discards the session directly: no save, no
confirmation**. This is Mohamed's explicit decision for the shade and
supersedes the earlier "same confirmation as in-app" note **for shade
cancel only**. The in-app Discard button keeps its recorded-time
confirmation (PR #20 rule) unchanged. Finish from the shade saves the
session exactly like the in-app Finish.

## Completion in the background

The foreground service wakes at the countdown end instant, flips the
shade notification to its complete state (Finish/Cancel), and enqueues
a `complete` action. If auto-restart is on (known from the snapshot),
the shade rolls straight into the next session's chronometer. The
completion sound, saving the completed session, and auto-restart
bookkeeping happen in JS when it next runs (immediately if the webview
is alive), anchored at the completion instant, so no time is lost.

## Architecture

- Local path-dependency plugin crate
  `crates/tauri-plugin-studyflow-service/` (`links` = crate name,
  `build.rs` via `tauri_plugin::Builder` with `android_path`,
  `permissions/default.toml` granting **nothing** to the webview —
  Rust drives it, same pattern as the opener plugin). The app links it
  Android-only (`src-tauri/Cargo.toml` target gate) and registers it in
  `lib.rs`; desktop is a no-op and does not link it at all.
- Kotlin library (namespace `com.studyflow.service`, compileSdk 36,
  minSdk 24, core-ktx, appcompat, jackson, `:tauri-android`):
  - `StudyFlowServicePlugin` — `@TauriPlugin` with the
    `POST_NOTIFICATIONS` permission alias; sync/pending/acknowledge
    commands; queue flush on load/registerListener; body-tap intent.
  - `StudyFlowForegroundService` — `mediaPlayback|specialUse` with the
    special-use subtype property, `START_STICKY`, type mask per use
    (mediaPlayback while media plays, specialUse for the timer/paused
    media), owns notification rendering (ids 7101/7102), completion
    scheduling, and a platform `MediaSession` (no Media3) for
    lock-screen/system media controls.
  - `NotificationActionReceiver` — shade buttons, see above.
  - `ServiceStore` — persisted snapshots + durable action queue.
  - `StudyFlowNotifications` — branded rendering, channels, intents.
- `tauri-plugin-notification` is no longer used (removed from
  `Cargo.toml`): one native poster owns both ids, so nothing can
  double-post or fight over them. The small icon lives in the plugin
  library `res/`, so it merges into the CI-generated `gen/android`
  automatically; `scripts/patch-android-notification.mjs` no longer
  copies icons — it verifies the plugin assets/manifest declarations
  and fails loudly if they go missing (the existing workflow step and
  `generate-icons.mjs` hook run it unchanged).
- JS payloads/events/pending queues keep their shapes, extended
  compatibly: focus payload adds `targetSeconds`, `autoRestart`,
  `sessionId`; media payload adds `subtitle`; action events/queues
  carry objects (legacy plain strings still normalise).

## Permission (Android 13+)

`POST_NOTIFICATIONS` is requested **once per app run, the first time a
session starts or media first plays** — never on launch. If denied,
there is simply no shade notification; the in-app timer/player is
unaffected and the app does not nag or re-ask in a loop. Both channels
are low-importance (silent, no heads-up popup) and user-reconfigurable
in system settings.

## Play-policy notes

- `FOREGROUND_SERVICE_MEDIA_PLAYBACK`: user-started ambience/music
  playback with shade + MediaSession controls.
- `FOREGROUND_SERVICE_SPECIAL_USE`: the user-started ongoing focus
  timer with shade controls is not a standard FGS type; the manifest
  declares the subtype property explaining exactly that. A Play
  release would need the special-use declaration in Play Console
  (video/demo of the timer controls) — current builds are
  debug-signed sideload APKs, so this is a release-time step, not a
  code change.
- The service only runs while a timer session exists or media is
  active; finish/cancel/stop (or leaving the Focus Room for media)
  stops it. No boot receiver, no wake locks, no exact alarms.

## Honest limits

- **Playback is still the webview player** (WebAudio/HTMLAudio). The
  foreground service keeps the process alive for it, but on some OEM
  builds aggressive battery management can still stall WebAudio in the
  background; the shade state stays correct and controls queue
  durably either way. Leaving the Focus Room stops playback as before.
- **Media skip title lag:** Next/Previous from the shade flips the
  snapshot to Playing immediately, but the new track/soundscape title
  catches up on the next JS sync (the webview owns the queue).
- **Completion sound/save wait for JS** if the webview/process is
  dead; the shade itself updates on time (see above).
- **Ongoing ≠ undismissable on every Android version:** newer Android
  releases let users swipe away some ongoing notifications. The next
  state change (or relaunch) re-posts it.
- Not device-verified yet: behaviour above is from the plugin
  implementation and unit tests; it needs a real-device check on the
  next CI APK (permission prompt, chronometer rendering, background
  taps without opening the app, MediaSession controls, completion).
