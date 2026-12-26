# Android focus-timer notification

When a focus session starts on Android, StudyFlow posts an **ongoing
notification** in the shade and keeps it mirrored to the timer until the
session ends:

- **Branding:** StudyFlow timer small icon (`ic_stat_studyflow`), app
  icon as the large icon, mint accent (`#8BD7B5`, the app's `--mint`).
- **Title:** the selected task's title, or `<Mode> · StudyFlow` when no
  task is selected. **Body:** mode + state (`Pomodoro · focusing`,
  `Deep work paused · 15:00 remaining`, …).
- **Remaining time:** an Android chronometer (`setWhen` +
  `setUsesChronometer` + `setChronometerCountDown`) anchored to the
  session's wall-clock end instant, so the shade counts down by itself
  with no per-second updates. Flowtime counts up instead. Paused and
  complete sessions show the frozen time in the body.
- **Actions:** Pause/Resume (whichever applies), Finish, and Cancel.
  Tapping the notification body opens the app on the Focus Room.
- **Lifecycle:** one fixed notification id, updated in place on
  start / pause / resume / complete / auto-restart (the restarted
  session replaces it), and removed on finish / discard / idle. A
  recovered paused session re-posts it on launch.

## Cancel semantics (decision)

Cancel **discards the session without saving**, but it does not bypass
the existing recorded-time rule: shade actions bring the app to the
foreground, Cancel lands on the Focus Room and runs the exact same
`discardFocus()` handler as the in-app button, so a session with
recorded time still asks *"You have a running/paused focus session with
… recorded. Discarding this session will replace it…"* before anything
is lost (Mohamed's PR #20 confirmation rule). Cancelling the dialog
leaves the session — and its notification — untouched. The same
"same handler as the button" rule applies to Pause/Resume/Finish, so
shade and in-app behaviour can never drift apart.

## How it survives CI regenerating `gen/android`

`src-tauri/gen/android` is produced by `tauri android init` on every CI
run and is never committed, so nothing here edits generated files:

- The notification itself uses the **official
  `tauri-plugin-notification`** crate (target-gated to Android in
  `Cargo.toml`, driven from Rust in `src-tauri/src/focus_notification.rs`;
  no frontend capability is granted, same pattern as the opener
  plugin). Tauri merges the plugin's Android library and its
  `POST_NOTIFICATIONS` manifest entry into the generated project
  automatically.
- The only generated-tree inputs are the two icon drawables, copied in
  after init by `scripts/patch-android-notification.mjs` (wired into
  `.github/workflows/android-build.yml`; sources live in
  `android-res/drawable/` and `src-tauri/icons/`). The script is
  idempotent and fails loudly if init has not run, so CI cannot
  silently ship the stock fallback icon.
- JS side: pure payload/action logic in
  `src/engine/focus-notification.js` (unit-tested), a thin bridge in
  `src/lib/focus-notification.ts`, and one sync effect + one action
  listener in `src/App.tsx`. Desktop is a no-op at every layer (the
  plugin is not even linked), so Windows behaviour is unchanged.

## Permission (Android 13+)

`POST_NOTIFICATIONS` is requested **once per app run, the first time a
session actually starts** — never on launch. If denied, there is simply
no shade notification; the in-app timer is unaffected and the app does
not nag or re-ask in a loop. The notification uses a dedicated
low-importance "Focus timer" channel (silent, no heads-up popup), which
the user can reconfigure in system settings.

## Why no foreground service

The timer state is timestamp-based in the webview and the shade
countdown is rendered by Android's chronometer, so nothing needs to run
in the background: the countdown keeps ticking in the shade even if the
app process is frozen or killed, and on relaunch the recovered session
re-posts the notification. A foreground service would add a persistent
service, extra permissions (`FOREGROUND_SERVICE*`) and Play-policy
surface for no functional gain here.

## Media notification (ambience / My music)

When a soundscape or a My-music track plays on Android, a second
ongoing notification appears — **separate id (7102 vs the timer's
7101) and separate "Ambience & music" channel**, so timer and media
entries coexist and never replace each other; branding (icon, mint
accent) and the one-time permission prompt are shared.

- **Title/body:** track title (or soundscape name), with
  `My music · Playing/Paused` or the soundscape subtitle + state.
- **Actions:** Previous / Pause-or-Play / Next / Stop. Next/Previous
  move through the music queue (same skip logic as in-app, including
  restart-track on Previous after 3s) or cycle soundscapes; a
  single-track queue omits the dead skip buttons. Stop halts playback
  and dismisses the notification; pausing keeps it up for shade
  resume. Tapping the body opens the Focus Room (where the player
  lives). Leaving the Focus Room stops playback as before and removes
  the notification.
- **Web MediaSession layer:** the player also feeds
  `navigator.mediaSession` (metadata, playback state, position for
  music, play/pause/stop/next/prev handlers), so if the Android
  WebView surfaces a system media session for web audio, lock-screen
  media controls work too.

### Media limits (honest)

- This is **media-style, not a true Android MediaSession**: the
  notification plugin cannot attach a MediaSession token/MediaStyle,
  and the Web MediaSession layer depends on WebView support, which
  varies by device/Android version. A real native MediaSession would
  need a custom Kotlin plugin plus a media foreground service
  (`FOREGROUND_SERVICE_MEDIA_PLAYBACK`, Play policy declaration) —
  feasible future work, deliberately not faked here.
- Shade actions foreground the app (same plugin behaviour as the
  timer); there is no silent background skip/pause.
- Playback itself is still the in-app WebAudio/HTMLAudio player:
  leaving the Focus Room stops it, and aggressive OEM battery killing
  can stop background audio — the notification does not keep the
  process alive (no foreground service).

## Honest limits

- **Actions foreground the app.** The plugin delivers shade actions as
  activity intents, so Pause/Resume/Finish/Cancel bring StudyFlow to
  the front and then apply to the real timer state. There is no
  silent background pause/finish.
- **Cold-start action loss is possible.** If the process was dead and
  the tap intent is consumed before the action listener registers, that
  one tap can be lost; the recovered session re-posts its notification
  on launch and the user taps again. Warm taps are queued in Rust and
  drained on startup, and stale/duplicate taps are rejected by the pure
  action decider, so a late tap can never act on the wrong state.
- **Completion while killed:** the chronometer stops at zero in the
  shade, but the completion sound/save/auto-restart still happen when
  the app next runs (existing recovery behaviour), not from the shade.
- **Ongoing ≠ undismissable on every Android version:** newer Android
  releases let users swipe away some ongoing notifications. The next
  state change (or relaunch) re-posts it.
- Not device-verified yet: behaviour above is from the plugin's Android
  implementation and unit tests; it needs a real-device check on the
  next CI APK (permission prompt, chronometer rendering, action taps).
