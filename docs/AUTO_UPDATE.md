# In-app auto-update (activation for 1.6.1)

The app contains the Tauri updater: on launch it checks
`https://github.com/Msrfr4/StudyFlow/releases/latest/download/latest.json`
(at most once a day), prompts "Update available — Update now?", downloads
the signed NSIS installer with progress, installs passively, and relaunches.
Settings → Updates has a manual check + Update now. Choosing "Later" only
dismisses that prompt; there is no permanent skip.

## How activation works

- The signing secret `TAURI_SIGNING_PRIVATE_KEY` is already in GitHub
  Actions secrets (added by Mohamed; the key has no password, so
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` may stay unset). Never commit the
  private key; losing it stops in-app updates for installed copies.
- Source `src-tauri/tauri.conf.json` deliberately keeps
  `"createUpdaterArtifacts": false`. That keeps the currently active
  workflow and fork pull requests (which receive no secrets) green.
- The staged workflow in `docs/windows-release-workflow.yml` flips
  `createUpdaterArtifacts` to `true` **in the runner only**, and only when
  `TAURI_SIGNING_PRIVATE_KEY` is present, so same-repo builds produce the
  signed updater artifact (`StudyFlow_<version>_x64-setup.exe.sig`) beside
  the installer. Fork PRs build unsigned instead of failing.
- On a version tag (for example `1.6.1`), the workflow's publish job
  generates `latest.json` with `scripts/generate-latest-json.mjs` and
  creates/updates the GitHub Release with three assets: the installer, its
  `.sig`, and `latest.json`, marked Latest. The tag must match
  `package.json` version or the build fails before publishing.

## Mohamed's one-time steps (in the browser)

1. Copy `docs/windows-release-workflow.yml` over
   `.github/workflows/windows-release.yml` (GitHub web UI: open the staged
   file, copy all; open the workflow file, edit, paste over, commit).
   Luna's GitHub App has no workflows permission, so this copy is manual.
2. Wait for the push-triggered **Build StudyFlow for Windows** run to go
   green. Its artifact should now contain the installer **and**
   `StudyFlow_1.6.1_x64-setup.exe.sig`.
3. Create the tag/release trigger: Releases → Draft a new release → tag
   `1.6.1` (create new tag on publish, target `main`) — or push tag
   `1.6.1` from git. If you draft it in the UI, you may publish it empty:
   the tag-triggered workflow uploads the installer, `.sig`, and
   `latest.json` itself and sets the title/notes. No manual asset upload
   or artifact download is needed.
4. Verify the release shows `StudyFlow_1.6.1_x64-setup.exe`,
   `StudyFlow_1.6.1_x64-setup.exe.sig`, and `latest.json`, marked Latest.
5. Open the installed 1.6.0 copy (or Settings → Updates → check) and
   confirm it offers 1.6.1. That is the first live proof of the updater.

## Future releases

Bump the version everywhere (`package.json`, `package-lock.json`,
`src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` + `Cargo.lock`,
`CURRENT_APP_VERSION` in `src/engine/update-check.js`), add
`docs/RELEASE_NOTES_<version>.md`, merge to `main`, then tag `<version>`.
The workflow builds, signs, and publishes everything.
