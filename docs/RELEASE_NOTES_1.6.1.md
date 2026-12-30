# StudyFlow 1.6.1

## What's fixed
- **YouTube audio import has no size limit.** Long mixes whose audio track
  is larger than 60 MB now import at the best available quality instead of
  silently producing no file ("No audio track was downloaded").
- **My Music uploads are uncapped too** — device storage is the only limit.
  The 3-hour duration limit for YouTube imports remains.
- **In-app auto-update goes live with this release.** Installed copies check
  GitHub Releases at most once a day on launch (and from
  Settings → Updates), ask before installing, then download the signed
  installer, install passively, and relaunch. Choosing "Later" only
  dismisses that prompt.

## Download
- Windows x64: `StudyFlow_1.6.1_x64-setup.exe` (NSIS). The installer is not
  Authenticode-signed (no paid Windows certificate), so SmartScreen may
  warn on manual installs: More info → Run anyway, only from the official
  Releases page. The separate updater signature (`latest.json` + `.sig`)
  is what the in-app updater verifies.
- Android: development paused; no APK in this release.
