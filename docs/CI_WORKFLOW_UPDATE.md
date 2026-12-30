# CI workflow update — staged copies, Mohamed applies

Luna's GitHub App has no **workflows** permission, so it cannot edit
`.github/workflows/*` directly. Updated workflow files are therefore staged
in `docs/` and Mohamed copies them over the active ones. Nothing in `docs/`
runs in CI by itself.

## What changes

| Staged file | Copy over | Change |
| --- | --- | --- |
| `docs/windows-release-workflow.yml` | `.github/workflows/windows-release.yml` | `npm ci`; **Run Rust tests** gate; signed updater artifacts when `TAURI_SIGNING_PRIVATE_KEY` is present (fork PRs build unsigned); on a version tag, auto-publishes the GitHub Release with installer + `.sig` + `latest.json` (see docs/AUTO_UPDATE.md) |
| `docs/android-build-workflow.yml` | `.github/workflows/android-build.yml` | `npm install` → `npm ci` (and the stale "no package-lock.json yet" comment removed) |

Everything else — triggers, runners, signing notes, artifact names and
retention — is unchanged from the active workflows. The staged Android file
was regenerated from the current active workflow; it replaces the older
stale copy that used to sit in `docs/`.

Why:

- **`npm ci`** — `package-lock.json` is committed now, so CI should install
  exactly the locked dependency tree instead of resolving fresh versions on
  every run. Side effect, intended: if `package.json` changes without the
  lockfile being updated (`npm install` locally, commit both files), CI
  fails fast instead of silently drifting.
- **`cargo test` on Windows** — the Rust tests, including the backup
  regression suite (export/delete/restore round-trip, invalid backup
  leaving the workspace unchanged, encrypted-backup wrong-password/tamper),
  previously ran nowhere in CI. The Windows runner is the primary platform
  and needs no extra system libraries beyond the MSVC setup already there.
  Expect the Windows job to take a few minutes longer for the test compile;
  the Tauri build afterwards reuses much of it.
- **No `cargo test` in the Android workflow, deliberately** — a host-target
  `cargo test` on the Ubuntu runner would need the Linux desktop
  (WebKitGTK) development libraries installed first, and would only re-run
  the same tests the Windows workflow already gates on the same
  push/pull-request triggers. Android-target Rust is still compiled by the
  APK build itself. If Android development resumes and a Linux test gate is
  wanted, add the Tauri Linux prerequisites (`libwebkit2gtk-4.1-dev` etc.)
  plus the same `cargo test` step there.

## How to apply (Mohamed, one time)

From a local clone on the branch that contains these staged files:

```powershell
# Windows / PowerShell
Copy-Item docs\windows-release-workflow.yml .github\workflows\windows-release.yml -Force
Copy-Item docs\android-build-workflow.yml   .github\workflows\android-build.yml   -Force
git diff .github/workflows   # review: only the changes in the table above
git add .github/workflows
git commit -m "CI: npm ci + cargo test gate"
git push
```

```bash
# macOS / Linux / Git Bash
cp docs/windows-release-workflow.yml .github/workflows/windows-release.yml
cp docs/android-build-workflow.yml   .github/workflows/android-build.yml
git diff .github/workflows
git add .github/workflows
git commit -m "CI: npm ci + cargo test gate"
git push
```

The `# STAGED COPY …` comment block at the top of each staged file may be
deleted after copying; leaving it is harmless.

Alternatively, edit the two files in the GitHub web UI and paste the staged
contents over them.

## Verify after pushing

1. Open the repository's **Actions** tab; the push should trigger
   **Build StudyFlow for Windows** and **Build StudyFlow for Android**.
2. In the Windows job, confirm the steps **Install JavaScript
   dependencies** (`npm ci`), **Run Rust tests (including backup
   regression)**, and the NSIS build all pass, and the
   `StudyFlow-Windows-x64` artifact is uploaded.
3. In the Android job, confirm `npm ci` passes and the
   `StudyFlow-Android-APK` artifact is uploaded.

If `npm ci` fails with a lockfile-out-of-sync error, run `npm install`
locally and commit the updated `package-lock.json` — do not revert to
`npm install` in CI.

## Rollback

Revert the workflow commit (`git revert <commit>` and push). The staged
copies in `docs/` stay as the record of the intended state either way.
