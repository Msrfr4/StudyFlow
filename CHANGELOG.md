# Changelog

## 1.7.2 — 2026-12-31

- Circular mini timer pop-up now has a pause/play button: pause a running session, resume a paused one, or start from ready, without bringing the main window forward. Works in the native always-on-top mini window and the in-app floating timer, in English and Arabic; a completed session still finishes from the main window.

## 1.7.1 — 2026-12-30

- Focus Room auto-selects the next task (generated plan order first, then today's tasks by creation order; explicit choices, including "No task", are respected, and finishing a session advances to the next task). Task picker suggests today's tasks with a "See all tasks" grouped expansion.

- Arabic UI: user-authored subject/task/exam names are never translated.
- Arabic statistics insights, subject balance, and donut labels now use complete Arabic templates; sessions without a subject show as «بدون مادة».

## 1.7.0 — 2026-12-30

- Full Arabic interface option in Settings → Language (English remains the default): every page, dialog, toast and mini window switches to Arabic right-to-left instantly, with Arabic dates; the choice persists and travels in backups.
- Arabic typography: bundled IBM Plex Sans Arabic offline (OFL 1.1, weights 400/500/600/700) with a stronger size/weight hierarchy; Settings uses the full width in two columns on wide screens, with My music above Appearance.
- The app tour now runs on first open on desktop and phone alike (once per tour version), replayable any time from Settings → App tour.

## 1.6.1 — 2026-12-30

- My music: removed the 60 MB per-file limit entirely. YouTube import now downloads the best available audio track at full quality with no size cap (long mixes over 60 MB import correctly instead of silently producing no file), and uploaded audio files are likewise uncapped — device storage is the only limit. The 3-hour duration limit for YouTube imports remains.

- Auto-update activation prepared: the staged Windows release workflow signs updater artifacts when the signing secret is present and, on a version tag, publishes the installer, its `.sig`, and `latest.json` to GitHub Releases so installed copies can offer the update in-app.

## 1.6.0 — 2026-12-29

Translator replaces AI chat (bundled offline English↔Arabic Bergamot + online fallback, no API key), profile name/avatar + 12 full-palette themes (background/surface/text/border/accent app-wide, dashboard banner follows the theme; no sidebar profile card — profile via the top-right avatar and Settings), YouTube audio import (tested working), My Music first always with compact real-recording soundscapes, encrypted + rotating backups, auto-update built (inactive until signing secret), Windows-primary (Android paused), reliability audit fixes. Installer grows to roughly 75–85 MB (translation models + yt-dlp).

### Full-palette themes, sidebar profile card removed (PR #41–#42)

- Themes now change **everything**: each of the 12 themes carries a full
  palette — background, surfaces, text, borders, and accent — applied
  app-wide (sidebar, cards, dashboard banner, mini windows), with no
  hardcoded leftover green. The dashboard banner follows the active theme.
- The sidebar profile card is **removed**. Profile is reached from the
  top-right avatar or Settings → Profile.
- **My Music is always first** in the Focus Room ambience panel (even
  before you add any tracks), followed by compact soundscape rows
  labelled as real recordings.
- YouTube audio import tested working end to end.

### Audit fixes (2026-12-29)

- Backup restore accepts all 12 gallery themes (Rust allowlist was
  dark/light only and rejected the app's own backups); profile
  name/avatar saves no longer flash NaN; updater artifacts are off
  (`createUpdaterArtifacts: false`) until the signing secret is added,
  so Windows CI stays green — see docs/AUTO_UPDATE.md.
- Encrypted export uses the native save dialog (success only after the
  write); plain-backup import capped at 64 MB in UI and Rust.
- YouTube import: `--ignore-config`, stderr drained, 15-minute timeout,
  one-at-a-time guard, temp cleanup on all paths, main-window-only
  cancel, and the stored file is named/typed from the actual container
  (m4a/webm/opus).
- Bergamot packs fail closed on hash verification, with download size
  and timeout caps; soundscape load errors surface in the UI; copy now
  says real recordings, with credits/licenses shipped in
  Settings → About & licenses (incl. Bergamot MPL-2.0).
- Update "Later" no longer permanently skips a version; the daily-check
  timestamp is recorded only after a successful check; download
  progress is shown. Mini windows re-theme live; the theme toggle
  preserves your last dark/light theme. Avatar dimensions are capped
  (checked from the file header). Dead QuickCapture and habits
  CRUD/seeding removed (tables and backup compatibility kept).

### Backup reliability (multi-AI review consensus)

- Backup export now uses the native save dialog and a real filesystem write (`tauri-plugin-dialog` + `tauri-plugin-fs`, main window only) instead of a Blob/anchor download, which Android WebViews can ignore silently. Success is shown only after the write resolves; cancelling the dialog is silent; failures say no file was written.
- Automatic rotating backups: once per day after startup, and a snapshot of the current workspace before every restore, written atomically by a new Rust command into `backups/` under the app data folder, newest seven kept, corrupt payloads rejected before they can evict good backups. These protect against bad restores and bugs only — uninstall deletes them, so manual export outside the app is still the real safety copy.
- `package-lock.json` committed; both GitHub workflows now install with `npm ci`.
### Real-recording soundscapes, My music first, compact cards

- Soundscapes are now real recordings (rain, ocean, forest, soft keys,
  piano, fireplace, wind, night crickets/frogs) instead of synthesized
  audio: seamless 45-75 s loops, loudness normalized to about -23 LUFS,
  stereo Opus bundled offline (about 4.0 MB). Sources and licenses
  (public domain / CC BY) are in docs/SOUNDSCAPE_CREDITS.md.
- My Music always leads the Focus Room ambience panel — first even
  before any tracks are added (with the add-music prompt) — and the
  compact real-recording soundscapes follow.
- Soundscape cards are compact rows instead of large tiles.
- Soundscapes play through a real audio element and the Web
  MediaSession is no longer Android-only, so Windows system media
  controls and media keys (play/pause/stop/next/prev) work for
  soundscapes from outside the app, like My music.

### Sidebar reordered by daily use

- Navigation groups are now Daily (Dashboard, Focus room, Translator),
  Planning (Study planner, My tasks, Calendar), and Academic (Subjects,
  Exams & deadlines, Statistics). Mobile bottom bar and app tour follow
  the same order.

### Profile moves into Settings

- The sidebar "Profile & connections" page is gone, and so is the
  sidebar profile card. Profile (name, picture, connections) now lives
  at the top of Settings, reachable from Settings itself or the
  top-right avatar, which opens Settings scrolled to the Profile
  section.

### Profile picture

- Add a profile picture on the Profile page (PNG/JPG/WebP from this PC).
  It is center-cropped to a circle, resized to 256x256, and stored locally
  as a small data URL in settings — small enough to travel with workspace
  backups, with corrupt/oversized values dropped on restore. It shows in
  the top-right of the top bar (clicking it opens Profile), the sidebar
  workspace, the dashboard banner, and the profile hero; without one, the
  name initial shows as before. Change/remove any time. (Final 1.6.0:
  no sidebar profile card — the picture shows in the top-right avatar,
  the dashboard banner, and the profile hero.)

### Translator page replaces AI chat

- The AI chat page, Gemini settings/API key, and persona prompt import are
  removed. In their place: a Translator page (also in the Focus Room and
  the floating mini window) with instant debounced translation, automatic
  language detection, swap, copy/paste/clear, text-to-speech on both
  sides, history/favorites/saved words, character count, and an English
  dictionary card for single words.
- Hybrid engine: online translation via MyMemory (anonymous, sentence
  chunking for its 500-byte request cap, 6 s timeout) with a silent
  fallback to offline Mozilla Bergamot models. English ↔ Arabic models
  are bundled into the app at build time by `scripts/fetch-bergamot.mjs`
  (pinned paths + SHA-256, ~51 MB gzipped, not committed); other language
  pairs can download offline packs from the Mozilla registry into
  IndexedDB and pivot through English. No API key, no account.
- Database, backups, and existing user data are untouched. The Rust
  Gemini session commands are gone; the connectivity probe now also
  serves the mini translator.
### Friend-feedback fixes: session length sync, visible pause, external music stop, queue loop

- Settings → Study preferences → Preferred focus session and the Focus Room session-length picker are now one value: changing either updates the other immediately (idle timer retargets at once; a running/paused session keeps its target and the new length applies to the next session). Pomodoro/Deep-work mode switches and finish/discard resets use the preferred length instead of hardcoded 25/60.
- The running session's Pause control is now the primary, clearly labelled "Pause session" button (Resume likewise), on phone and desktop; shade/mini pause sync unchanged.
- Music can be stopped from outside the app: Android shade/lock-screen Stop already existed and now also rewinds the track; on Windows the Web MediaSession is no longer Android-gated, so WebView2 surfaces StudyFlow in the system media overlay (SMTC) and media keys (play/pause/stop/next/prev) work without opening the app.
- My-music queue loop-all is the default (explicit Loop one/off choices still respected), the loop button is always enabled and labelled "Loop all / Loop one / Loop off", and the last track ending restarts the queue from the first track.
### Encrypted backup and manual update check

- Settings → Backup can now export a **password-encrypted backup**: the existing version-1 workspace snapshot wrapped in AES-256-GCM, key derived with Argon2id (OWASP parameters: 19 MiB, 2 iterations, parallelism 1), fresh random salt/nonce per file, and the envelope header authenticated as GCM additional data. Importing an encrypted file asks for the password (typed in Settings before choosing the file); a wrong password or any tampering is rejected before the restore confirmation, with the workspace untouched. Plain JSON backups export and import exactly as before. The password is never stored and cannot be recovered if forgotten.
- Settings → Updates adds a **manual update check** against GitHub Releases (`Msrfr4/StudyFlow`): it compares the latest release tag with the running version using semantic-version rules and, only on your click, opens the release page in your browser. Nothing downloads or installs automatically, and no study data is sent. The Windows installer remains unsigned (no signing certificate bought), so SmartScreen may warn on manually downloaded installers — only run builds from the official Releases page.

## 0.5.0 — 2026-12-26

First public release: Windows NSIS installer and Android APK on GitHub Releases, MIT license, mobile-first Android UI, spotlight tour, background notification controls, Gemini AI chat/translator, statistics insights, and repo branding. The PR #24 entries below shipped in this release.

### Android background notification controls

- Timer Pause/Resume/Finish/Cancel and media Play/Pause/Next/Previous/Stop now work from the notification shade **without opening the app**, via a new local foreground-service plugin (`crates/tauri-plugin-studyflow-service`): broadcast action receiver, persisted Kotlin snapshots, durable timestamped action queue, platform MediaSession, completion handling in the background (auto-restart rolls the shade into the next session). Shade Cancel discards directly without saving/confirmation (in-app discard keeps its confirmation). `tauri-plugin-notification` removed; desktop unchanged. Design/limits/Play notes: docs/ANDROID_FOCUS_NOTIFICATION.md.

### PR #24 Android media notification

- Playing an ambience soundscape or My-music track on Android now posts a separate ongoing media notification (own id/channel, coexists with the timer notification; shared branding and one-time permission prompt): track/soundscape name, Playing/Paused state, Previous / Play-Pause / Next / Stop actions running the same in-app handlers; tap opens the Focus Room; Stop or leaving the Focus Room dismisses it. The player also feeds the Web MediaSession API (metadata/position/handlers) for lock-screen controls where the WebView supports it. Honest limit: media-style, not a true native MediaSession (that needs a custom Kotlin plugin + media foreground service) — see docs/ANDROID_FOCUS_NOTIFICATION.md.

### PR #24 Android focus-timer notification

- Starting a focus session on Android now posts an ongoing shade notification (StudyFlow icon, mint accent, task/mode title) with a chronometer counting the remaining time down by itself (Flowtime counts up); paused/complete states show the frozen time. Actions: Pause/Resume, Finish, Cancel; tapping opens the Focus Room. It updates in place across pause/resume/complete/auto-restart and is removed on finish/discard.
- Cancel discards without saving but keeps the recorded-time confirmation: it opens the Focus Room and runs the same discard flow as the in-app button. Pause/Resume/Finish likewise run the exact in-app handlers.
- Implemented with the official tauri-plugin-notification driven from Rust (Android-only dependency, no frontend capability), so it survives CI regenerating gen/android; branded icon drawables are copied in after `tauri android init` by scripts/patch-android-notification.mjs. POST_NOTIFICATIONS is requested once, when the first session starts; denial just means no shade notification. No foreground service (chronometer + timestamp timer need no background code). Desktop unchanged. Design/limits: docs/ANDROID_FOCUS_NOTIFICATION.md.

### PR #24 spotlight guided tour

- App tour rebuilt as a per-page spotlight walkthrough (12 steps): Next/Back actually navigate Home → Planner → Tasks → Focus → AI chat → Statistics → More → Settings, dimming the screen and ringing the real element each step explains (Up Next/Start focus, Build plan, New task + filters, timer, modes/session lengths, translator, ambience, AI composer + Gemini key note, statistics overview, More, Settings/replay), with a thought-bubble card whose tail points at the element.
- Bubble placement avoids the element, bottom navigation, and safe areas; target is scrolled into view and the ring/bubble recompute on scroll, resize, and orientation change. Back/Skip/progress, focus trap + ARIA dialog/progressbar/live region, >=48px targets, reduced-motion respected.
- Auto-shows once on Android/phone with a new seen-flag version (v3), so everyone gets the new tour once; desktop never auto-shows. Replay from More → App tour or the new Settings → App tour section.

### PR #24 custom picker + AI composer fix

- All 19 native selects replaced with an in-app picker (bottom sheet on phones, dropdown on desktop): Focus Room task, task subject/priority/category, exam/lecture/topic fields, settings, Gemini model, translate-to. Search for long lists, checkmark selected, keyboard/ARIA, >=48px rows.
- AI chat composer anchored just above the bottom nav; suggestions scroll above it with no overlap and no large gap; keyboard lifts it only above the keyboard.
- Task editor sheet header sticky and fully visible with safe-area padding.
- Planner Build/Replan now auto-scrolls to the generated plan and shows a "Plan ready" toast (reduced-motion respected).

### PR #24 mobile UI v3 polish (design proposal)

- Bottom nav is now Home / Planner / Tasks / Focus / AI Chat; Calendar, Exams, Statistics, Subjects, Profile, Settings and App tour live in the More sheet.
- Dashboard (phone) is a daily command center: Up Next card (next study block or most urgent task) with Start focus, focus-today/tasks-done stats, today's priorities and upcoming exams; banner/metrics/energy/rescue depth hidden on phones.
- Focus Room: timer stays dominant, calmer break/completion states, translator/Brain Dump/Resume Point/music as stacked expandable sections.
- AI Chat: study prompt suggestions, copy response, visible Stop generating, keyboard-aware composer (visualViewport), Arabic/English dir=auto preserved.
- Tasks: Today/Upcoming/All filters, grouped list (Overdue/Today/Upcoming/No date/Completed), priority flags, subtask progress bars, editor as a bottom sheet on phones. Quick Capture stays removed.
- Planner: 7-day date strip centred on the selected day; timeline blocks colour-coded by meaning (study/break/lecture/exam prep/locked/proposed) with kind badges.
- Design tokens: consistent radii/spacing, >=48px touch targets, 150-250ms transitions with reduced-motion off-switch, zero horizontal overflow at 360/390px. Desktop unchanged.

### PR #24 mobile UI v2 (phone-native redesign)

- Mobile layout rebuilt phone-first: zero horizontal overflow at 360/390px (min-width:0 everywhere, single-column grids, headings wrap), Focus timer hero sized to viewport, mode/length chips wrap in grids, soundscapes 2-column grid fits, now-playing is a compact stacked player that no longer covers the bottom nav or timer actions, extra bottom padding so nothing hides behind the nav. Desktop unchanged.
- Desktop-only focus features hidden on phones: mini floating timer/translator widgets and Minimal focus heading actions (native mini windows remain a Windows feature); translator stays as a simple stacked card in the Focus room.
- First-run tour fix: phone detection fallback (coarse pointer + narrow viewport) for Android WebViews with reduced UA, and storage key bumped to v2 so users who never saw the tour get it once. Tour step updated to the in-room translator.

### PR #24 second audit + Android first-run tour

- Android first-run tutorial: an 8-step swipeable tour (Welcome, Focus Room/timer, Planner/Tasks, AI chat/translator + Gemini key in Settings, Statistics, Ambience/My music, Mini widgets, Done) shown once on Android only, skippable, replayable from More → App tour. Desktop unchanged.
- Scheduler/planner fixes: virtual exam-prep topics no longer re-scheduled every day of a week plan (300 min became 1,260), missed virtual prep now triggers replan, tasks due earlier today schedule instead of dropping, past-exam prep and completed/cancelled tasks excluded, today plans clip to now, negative breaks sanitized, future start_at respected, week endDate inclusive, lecture HH:MM:SS busy blocks parse.
- Timer: corrupt persisted focus state is normalized instead of propagating NaN.
- DB: failed Database.load no longer poisons the cache, listBlocks 200 cap removed, Brain Dump convert retry is idempotent, numeric CRUD sanitized, invalid availability window falls back to defaults.
- Backup: non-numeric values in numeric columns rejected pre-restore; Rust settings validation mirrors frontend.
- Rust: plan apply no longer deletes completed/running generated blocks; replace-apply aborts if a previewed block became locked/completed/running; focus save rejects garbage/backwards timestamps.
- Stats insights degrade gracefully on invalid input; consistent-weekday dedupes days.

### PR #24 audit fixes (data safety, mini-window security, mobile UI)

- Database close→Rust→reopen operations (focus save, plan apply, backup restore) and backup export now run on one serialized queue, so concurrent calls wait instead of closing the connection under each other; Rust restore/apply connections set a busy timeout. Restoring a backup clears any locally persisted in-progress focus session instead of resurrecting it against the restored data, and a post-restore refresh/reopen hiccup is no longer reported as a failed restore.
- Backup settings are semantically validated before anything commits: a missing `onboarding_complete` is defaulted, corrupt `available_days`/numeric/theme/time values fall back to migration defaults (frontend), and Rust re-validates before opening the database. Settings parsing at boot is defensive too, so a corrupt value can no longer brick the app.
- Planner apply and missed-work replan: in-flight guard with disabled buttons, user-facing error on failure (preview kept for retry), and expired-proposal staleness check for the planner too. Confirm-then-replace re-checks the session identity after the dialog and aborts if it changed. Confirm dialogs can't double-settle and resolve their queue on unmount.
- Tauri capabilities are split per window (mini windows have no SQL access) and every custom command is label-gated (database/plan/save/toggle/key-write main-only; a mini may only close itself). Closing the main window closes the minis and clears the in-memory key; the mini toggle state syncs when a mini is closed from its own button. CSP gains `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` and drops unused `asset:`/`frame-src`.
- Mini timer receives an absolute deadline + monotonic version, subscribes before reading, and interpolates locally, so it keeps ticking while the main window is minimized. Gemini key save/clear now await the Rust sync and warn honestly if the mini widgets could not be reached (especially on clear).
- Mobile: the floating now-playing bar no longer covers the sticky timer actions (they stick above it); More sheet and generic modals trap focus, close on Escape, restore focus, and carry dialog labels; confirm/settings traps recapture escaped focus. The 500ms UI tick only runs while the timer runs (1s + visibility otherwise), chat markdown is memoized, music metadata loads via cursor without materializing every blob, music reloads are generation-guarded, saved mini-widget positions are upper-clamped to the viewport, and Recent sessions exclude breaks.

### PR #24 quality hardening (independent review)

- Gemini key/model changes in Settings now sync live to the open native mini translator (targeted, versioned event; clearing the key clears it there immediately). Key read/write commands are restricted to the intended windows; the key stays memory-only.
- AI chat and Focus translator requests are cancelled automatically when leaving the page, with no state updates after unmount; manual Cancel and drafts are preserved.
- Gemini settings open as a real bottom sheet from AI chat on phones (key hidden by default, model + persona controls, save feedback, Escape/focus restore), sharing one form with desktop Settings. Saving is explicit (Save/Update or Clear) instead of applying every keystroke.
- Date picker: full keyboard support — focus trap, Escape closes, focus returns to the trigger, arrow/Home/End/PageUp/PageDown date navigation, richer aria labels.
- Music player hardened against async races: rapid track switching, double-clicking a loading track (now cancels the load), pausing while loading, deleting the selected track, and leaving the Focus Room can no longer play the wrong track or leak object URLs.

### MP3 playback fix, native mini windows, Gemini key in Settings

- New StudyFlow logo (Mohamed's chosen Nano Banana version: mint/teal S ribbon flowing into an open book inside a timer ring with a dot head, on dark green-black) integrated everywhere: sidebar, boot/error screens, minimal-focus heading, and favicon replace the old "S" tile. App icons (Windows ICO/PNG set, Android launcher mipmaps) are regenerated from embedded artwork by `scripts/generate-icons.mjs` on `npm install` and at build start, so CI installer/APK builds bundle the new icon.
- Fixed Android CI failing with "icon …/icon.png is not RGBA": the embedded logo PNGs were RGB (PNG color type 2); all icon PNGs, the Android mipmap, the ICO entries, and the in-app logo are now RGBA (color type 6), with a regression test asserting the PNG header of every embedded icon.
- Focus Room layout: the Start/Pause/Resume/Finish actions now sit above "Where did you stop?", and the Auto-restart session toggle moved up beside the SESSION LENGTH controls (mobile order updated to match).
- Native "tauri.localhost says…" confirm/alert dialogs replaced app-wide with a designed in-app modal (app palette/radius, dark/light, bottom-sheet on phones): paused-session replace/discard, delete task/subject/step/music track, backup restore, and error/info alerts. Cancel, Escape, and backdrop click all mean no change, exactly as before.
- Sidebar: the visible scrollbar line is gone (scrolling still works), scrollbars app-wide are slim and quiet, and a topbar button collapses the sidebar to an icons-only rail (preference remembered, tooltips on icons). Mobile bottom navigation is unchanged.
- Mini timer window is now purely circular: the native window is transparent with no square shadow, and the page/container backgrounds are transparent, so only the round timer disc renders — no square border or backdrop. The mini translator keeps its rounded rectangle with clean transparent corners.
- Fixed uploaded MP3s failing with "could not be played" on Windows: the CSP now allows `media-src 'self' blob:` (blob media was blocked by `default-src 'self'`), and audio MIME types are normalized from the file extension when the picker/IndexedDB reports an empty or generic type (`audio/mp3`/`audio/x-m4a` canonicalized too). Existing uploads are repaired on read, so no re-upload is needed.
- Mini timer on desktop now opens two native always-on-top windows (circular timer + translator, each draggable with its own X) that stay visible when StudyFlow is minimized. The main window remains the single timer source of truth and pushes state through Rust; the Gemini key/model are shared via Rust in-memory session state only — never disk, localStorage, backups, or logs. Android keeps the in-app floating panels (native overlay would need a special permission).
- The Gemini API key now has a single home: Settings → Gemini AI (key, model, persona import). The key field was removed from AI chat and the translator; both show a hint linking to Settings when no key is set, and the key applies app-wide including the mini widgets. It remains memory-only for the app session.
- Focus Room right rail: the AI translator now sits above Ambience & music.

### Focus lengths, dashboard cleanup, custom date picker

- Focus Room session lengths are now 25 min, 60 min, and Custom: enter any whole number of minutes from 1 to 480 with inline validation. The chosen length persists with the focus state and auto-restart reuses it; Deep work now defaults to 60 minutes. Saved sessions and history are unaffected.
- Dashboard: the Quick Capture section was removed. Task creation elsewhere (New task, Tasks page) is unchanged.
- All date fields (task due date, exam date, planner date, study-day marker date) now use a custom calendar picker in the app's design instead of the native browser picker: month navigation, today highlighted, selected day filled, Clear/Cancel where applicable, keyboard/ARIA basics, and a bottom-sheet presentation on phones. Stored dates remain local `YYYY-MM-DD` keys; no database change.
- Creating a task now defaults the due date to today — computed dynamically at creation time, so opening the form tomorrow defaults to tomorrow. It can still be changed or cleared in the picker.

### Statistics smart insights

- Statistics page revived with smart insights computed only from real recorded sessions (completed pomodoro/deep/flowtime, local-day buckets): best focus time window, top subject share this week, average-session trend, most consistent weekday, and a neglected-subject warning when an exam is within 30 days. Insights only appear when the data supports them; otherwise a graceful empty state explains what unlocks them.
- New 12-week focus rhythm heatmap (GitHub-style, today outlined, per-day tooltips), weekly comparison (last 7 days vs the 7 before: focus time, sessions, average session with up/down badges), records (longest session, best day, longest streak, total focus), subject balance donut + bars with This week / All time toggle, and exam countdown rows showing days left against hours studied per subject.
- All new numbers come from SQL aggregates in `getAnalytics` (12-week daily, local-hour buckets, per-subject week/all-time, longest session) — no raw session lists, so totals stay exact regardless of history size. Hand-rolled SVG/CSS charts, existing palette, reduced-motion safe, responsive on mobile.

### Ambience & My Music Player

- Ambient soundscapes rebuilt for quality: stereo decorrelated pink/brown noise (Paul Kellet pink filter) with seamless loop crossfades instead of mono white noise, a generated-impulse reverb, slowly drifting stereo positions, and richer layers per profile — rain droplets and distant thunder, swelling stereo ocean waves, forest bird chirps, FM Rhodes-style soft keys, multi-harmonic humanized piano, stereo fireplace crackles, drifting wind gusts, and positioned night crickets with a rare distant owl. Starting, stopping and switching profiles now crossfade smoothly (equal-power) instead of cutting.
- My music: upload your own audio files in Settings (mp3, m4a, wav, ogg, flac, aac, webm; up to 60 MB each) and play them in the Focus Room. Files are stored on this device only (IndexedDB, works offline on Windows and Android) and are not included in the workspace backup — the Settings section says so and shows total storage used, with per-file upload results and delete.
- Focus Room ambience redesigned like a music app: gradient album tiles with play/pause overlays and animated equalizer bars for the eight soundscapes, track rows for your music, and a now-playing bar (artwork, play/pause, next/previous, seek with times, loop off/all/one, shared volume) that sticks in the panel on desktop and floats above the bottom navigation on phones while playing. Soundscapes and music never play at the same time, and everything still stops when you leave the Focus Room.

### Focus translator placement + separate floating mini widgets

- Mini timer button now opens two separate picture-in-picture elements: a circular mini timer (same ring design, smaller) and a translator box. Each drags independently, remembers its own position, and has its own small X to close only itself; pressing Mini timer again reopens closed ones (or closes both when both are open).

- Desktop Focus Room: the AI translator moved to the right rail, between Ambient soundscapes and Today's focus. On mobile it stacks first in that rail, right after the timer console.
- New "Mini timer" button in Focus Room opens a small floating panel (top-left by default) with the live session clock on top and, below it, a compact English↔Arabic translator with a swap-direction button (the current result becomes the new input). Drag it by its header anywhere; the position is remembered on this device. It reads the same timer state as the main clock (no second timer), shares the session Gemini key/model, and works the same on Android. In-app panel chosen over a separate native window so the memory-only API key and timer state stay shared and Android keeps working.

### AI Chat Redesign (Muse-chat style)

- AI chat restyled like a modern chat app in StudyFlow's existing colors, on desktop and mobile: clean conversation column without heavy card boxes, right-aligned user bubbles in the mint accent tint, plain assistant text with a small persona/model label and Markdown preserved, centered greeting with suggestion chips, animated typing dots (reduced-motion respected), and a minimal header with settings/clear icon buttons.
- Composer is now a sticky pill with a round send button that grows with the draft up to a cap; Enter sends and Shift+Enter adds a newline on desktop. Cancel remains while a request is in flight.
- API key, model, and persona import stay in collapsed settings (bottom sheet on mobile); the key remains memory-only and all cost/offline warnings are unchanged. Persona import, history cap, timeout/cancel, error messages, and the Focus translator are untouched.

### Mobile UI Redesign & Persona Prompt Import

- Fixed Gemini AI chat/translator returning 404 for new API keys/projects: the hardcoded `gemini-2.5-flash`/`gemini-2.5-pro` model IDs were deprecated ("no longer available to new users"). Model options are now `gemini-3.5-flash-lite` (fast, default) and `gemini-3.8-flash` (advanced). Gemini error responses now surface the API's own message (sanitized, key-redacted, truncated) with model-availability guidance on 404 instead of a bare status code.

- Phone layout (<=720px) redesigned as a mobile-native layer (`src/styles/mobile.css`); desktop layout and all functionality are unchanged, and there are no database schema changes.
- Focus Room on phones: large centred timer ring, scrollable mode chips (Pomodoro/Deep work/Flowtime/Short break/Long break), session-length chips, one primary Start/Pause/Resume/Finish action sticky in the thumb zone above the bottom navigation (Finish stays primary when a session completes), visible Auto-restart toggle, soundscapes as a horizontal chip rail with volume instead of a dominating grid, and Brain Dump / stopping point / translator as secondary accordion cards. The truncated focus-space topline is gone on phones.
- AI chat on phones is chat-first: message bubbles, a sticky pill composer above the bottom navigation, suggestion chips in the empty state, Clear in the header, and the API key/model settings collapsed into a bottom sheet. The key remains memory-only; cost and offline warnings are preserved.
- Persona prompt import in AI settings: import a JSON file (`name`, `description`, `system_prompt`; unknown fields such as `version` are ignored) with type, non-empty prompt, and 64 KB size validation. The persona is stored only on this device (localStorage), applied as the system instruction for AI chat (the translator keeps its strict translation-only instruction), shown with an honest "persona prompt" label — it runs on the configured Gemini model and is not the real person or assistant it may be named after — and can be removed at any time.
- Global phone polish: floating pill bottom navigation (Dashboard/Planner/Tasks/Focus/More), larger card radius and spacing, safe-area insets, 48px minimum touch targets, refined dark theme with a working light theme, and reduced-motion support.

### Gemini AI Chat & Focus Translator

- Replaced the Habits page with an optional Gemini AI chat (Flash/Pro, bring your own API key) and added an AI translator inside Focus Room. Habits tables, data, and backup compatibility are preserved; only the page and its dead UI styles were removed.
- The API key is held in memory for the app session only — never written to disk, SQLite, or workspace backups — and prompts are sent only to `generativelanguage.googleapis.com` (the single CSP connect-src addition). OS-keychain storage is a possible future decision; plaintext storage was deliberately not added.
- Requests time out (60s chat / 30s translate) with a Cancel button, offline failures show a friendly message, and only the most recent conversation slice (20 messages / ~24k characters) is sent to bound cost and latency; the full conversation stays visible locally.
- AI replies render a safe Markdown subset (code blocks, lists, bold, inline code) as React elements — model output is never injected as HTML. Streaming was not added; replies arrive whole.
- Core features remain fully offline; without a key or connection the AI surfaces show an error and nothing else is affected.
### Focus Complete & Auto-Restart

- When a timed Focus session reaches zero, **Finish session** is now the primary button and the dead Resume button no longer appears in the completed state. Save stopping point, Brain Dump, and discard (with its confirmation) are unchanged.
- Added an **Auto-restart session** toggle in the Focus Room (off by default, remembered on the device). When on, a completed Pomodoro/Deep session is saved and credited exactly once through the existing idempotent save path, the completion sound still plays, and a fresh session with the same task/mode/duration and a new session ID starts immediately. If saving fails, nothing restarts and the completed session stays for manual retry. Flowtime and breaks never auto-restart.

### Focus Data Integrity

- Focus statistics are now computed with SQL aggregates over all records; the 100-session list is recent history only. Sidebar daily goal, Dashboard, Focus Room, and Statistics use completed Pomodoro/Deep/Flowtime aggregates, so totals no longer stop at 100 sessions and non-completed sessions never count.
- Finishing a focus session is idempotent: each logical session gets a stable ID at start (preserved across pause/resume/recovery and legacy persisted state), the Finish action is guarded against rapid repeats, and the database inserts by that ID exactly once.
- Saving a session and crediting the linked task's actual minutes is one atomic Rust/SQLite transaction; duplicates, retries, and failures cannot double-count or half-save.
- Seven-day analytics use explicit local-midnight boundaries (exclusive upper bound) and always return exactly seven local calendar days, zero-filled.
- Rescue Mode, Discard, and starting a suggested break now ask for confirmation before replacing a paused/recovered (or running) focus session with recorded time; cancelling leaves the session untouched, and no dialog appears when no session has recorded time.
- Decided product rule: a focus session crossing local midnight counts entirely to its start day; its time is never split across days. This is the existing `started_at` bucketing, now documented and regression-tested rather than an open question.
- Backup validation now distinguishes absent legacy optional tables (normalized, still compatible) from present-but-malformed tables/rows (rejected before restore; a failed restore leaves the current workspace unchanged).

### 0.5.0 — Focus & Flow

- Added offline Dashboard Quick Capture for one-line Arabic/English tasks and date expressions, with AM/PM clarification for ambiguous times.
- Added per-task Resume Points with editing from task details and Focus Room, a Dashboard return-to-study card, and backup/restore support.
- Added Focus Room Brain Dump so thoughts can be captured without pausing the timer, then resolved or converted into tasks from Dashboard.
- Added Minimal Focus mode: hides navigation and secondary panels while keeping the active task, shared timer, Resume Point, and Brain Dump available; desktop users can exit with Esc and touch users have an on-screen exit control.
- Added an in-app three-note completion chime for Focus and Break countdowns using the Web Audio API. It does not guarantee delivery when the app is backgrounded, suspended, or closed.
- Added SQLite migration 003 for Resume Points and Brain Dump, plus compatibility for restoring older version-1 workspace backups.
- Verified Windows x64 NSIS installer and Android ARM64 debug APK builds in PR CI; the test suite reports 49/49 passing on both platforms and the Windows SQLite migration smoke test passes.
- Removed Google OAuth sign-in from the current product. Profile & Connections is account-free; the older 0.4.0 OAuth history below is retained only as a record of past development.

## Unreleased — Adaptive Study

- Merged open-ended Flowtime focus mode into main: elapsed time is recorded without a countdown target or automatic stop, with timestamp-based pause/checkpoint/recovery and an optional adjustable break suggestion.
- Added daily High / Medium / Low energy selection to the Dashboard, saved locally for the current device date.
- Added deterministic, explainable recommendations based on task priority, deadline urgency, and remaining estimated effort; critical and tasks due within 48 hours remain protected at every energy level.
- Kept energy recommendations additive: they do not change task data, schedule blocks, or existing priority lists.
- Added unit tests for energy-level ranking differences, urgent-task protection, filtering, explanations, and deterministic output.
- Added Rescue Mode as a read-only one-step recovery proposal using task value, deadlines, daily energy, and the next free availability window; dismissing it does not mutate the schedule, and it prepares a paused Focus Room timer.
- Added a preview-first missed-work recovery flow with today / next-seven-days horizons, deterministic reuse of the weekly scheduler, before/after session comparisons, and explicit unscheduled-work reporting.
- Replan replaces only generated sessions linked to the recovered work and their paired auto-breaks; unrelated/unlinked generated blocks, manual, locked, completed, cancelled, and currently-running blocks remain untouched.
- Added Planned Rest / Exception Day markers, editable notes, a five-week activity grid, and transparent continuity-streak logic; markers preserve existing continuity but never invent focus time or study days (merged in PR #19 with migration 004 and backup compatibility).
- PR #19 CI passed 108/108 Node tests on Windows and Android, the Windows SQLite migration smoke test, the Windows NSIS installer build, and the Android ARM64 debug APK build. Artifacts: [Windows](https://github.com/Msrfr4/StudyFlow/actions/runs/51827131636) · [Android](https://github.com/Msrfr4/StudyFlow/actions/runs/51827131596).
- Weekly Insights, AI providers, and Muse remote control remain planned.
- Physical-device installation, lifecycle, and visual QA remain outstanding before calling this a fully manually verified public release.

## 0.4.0 — Historical: Google Sign-In, Connectivity Probe & More Soundscapes

- Historical note: this OAuth implementation was later removed from the current product in v0.5.0; do not reintroduce it without a new product decision.\n- Moved the Google OAuth flow into the Rust backend (`google_connect`): PKCE, the loopback callback, the token exchange, and the profile lookup now happen natively, and the frontend never fetches Google endpoints or handles access tokens. Added matching `google_disconnect` and `google_connection_status` commands; the profile page restores a stored connection on launch and disconnect clears it.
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
