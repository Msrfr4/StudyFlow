# In-app auto-update setup (one-time, Mohamed)

The app already contains the Tauri updater: on launch it checks
`https://github.com/Msrfr4/StudyFlow/releases/latest/download/latest.json`
(at most once a day), prompts "Update available — Update now?", downloads
the signed NSIS installer with progress, installs passively, and
relaunches. Settings -> Updates has a manual check + Update now.
Choosing "Later" only dismisses that prompt — the version is offered
again on a later launch (once-a-day check throttle) and in Settings;
there is no permanent skip.

## What Mohamed must do once

1. Keep the updater private key safe. It was generated for this setup and
   delivered as a file (studyflow-updater.key). NEVER commit it. If it is
   lost, in-app updates stop working for already-installed copies.
2. In GitHub repo Settings -> Secrets and variables -> Actions, add:
   - `TAURI_SIGNING_PRIVATE_KEY` = the full contents of studyflow-updater.key
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` = (empty — key has no password)
3. Flip `"createUpdaterArtifacts"` back to `true` in
   `src-tauri/tauri.conf.json`. It is deliberately `false` right now:
   with it `true` and no signing key in CI, every Windows build fails
   when Tauri tries to sign updater artifacts. The updater code, public
   key, and endpoint stay in place either way; CI stays green until the
   secret exists.
4. In `.github/workflows/windows-release.yml` build step, pass those env vars
   and publish `latest.json` + the `.sig` file with each release. Easiest:
   switch the release job to `tauri-apps/tauri-action@v0` with
   `includeUpdaterJson: true`, env TAURI_SIGNING_PRIVATE_KEY(_PASSWORD),
   tagName `v__VERSION__`. (Workflow files cannot be edited by Luna's
   GitHub App — no workflows permission.)
5. Bump version in package.json + src-tauri/tauri.conf.json +
   src-tauri/Cargo.toml + `CURRENT_APP_VERSION` in
   src/engine/update-check.js (a Node test asserts all four match),
   tag the release. The next launch of older copies offers the update.

Until a signed release with latest.json exists, the launch check fails
silently and the manual check reports no in-app update.
