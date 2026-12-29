# Contributing to StudyFlow

Thanks for your interest in StudyFlow. Bug reports, feature ideas, documentation
fixes, and pull requests are all welcome.

## Ground rules

These principles shape every change; please keep them in mind before opening a
pull request:

1. **Data integrity first.** User data lives in a local SQLite database.
   Changes must preserve existing data and backups: schema changes go through
   versioned migrations, restore stays transactional, and nothing may silently
   discard a user's records or focus history.
2. **Offline core stays offline.** Planning, focus, and statistics must work
   with no account and no internet connection. Network features are opt-in
   only (for example online translation, with an offline fallback).
3. **Propose, don't overwrite.** The scheduler suggests plans and waits for
   approval; it never silently moves locked or manually placed blocks, and it
   never shames missed work.
4. **Simplicity over feature count.** StudyFlow exists to reduce the mental
   effort of deciding what to study and starting. Prefer the smallest change
   that solves the problem well.
5. **No secrets, ever.** Never commit API keys, tokens, keystores, `.env`
   files, personal data, or machine-specific absolute paths. If you
   accidentally commit a secret, rotate/revoke it immediately and tell the
   maintainer — removing it from the latest commit is not enough.

## Getting set up

Prerequisites:

- Node.js 20 or newer (Node 22 recommended) and npm
- Current stable Rust toolchain
- Windows: Microsoft C++ Build Tools with *Desktop development with C++*,
  plus Microsoft Edge WebView2
- Android (optional): JDK 17, Android SDK + NDK, and
  `rustup target add aarch64-linux-android`

```bash
git clone https://github.com/Msrfr4/StudyFlow.git
cd StudyFlow
npm install
npm run tauri:dev
```

You can also build the Windows installer and Android APK in GitHub Actions
without a local toolchain — see [docs/BUILD_WITH_GITHUB.md](docs/BUILD_WITH_GITHUB.md).

## Making a change

1. **Open or find an issue first** for anything beyond a small fix, so we can
   agree on the approach before you invest time.
2. **Branch from `main`** with a descriptive name, e.g.
   `fix/focus-timer-recovery` or `feat/weekly-heatmap`.
3. **Keep the change focused.** One concern per pull request; avoid unrelated
   refactors or formatting churn.
4. **Add or update tests.** Pure engine logic lives in `src/engine/` and is
   tested with Node's built-in test runner in `tests/`. Bug fixes should come
   with a test that fails before the fix where practical.
5. **Run the checks** before pushing:

   ```bash
   npm test
   npm run build
   ```

6. **Check both platforms.** StudyFlow ships on Windows and Android from one
   codebase. If your change touches layout, notifications, or native code,
   say in the pull request how you verified it on each platform — or state
   plainly what you could not verify. CI builds both targets; a green local
   frontend build alone is not proof the packaged app works.
7. **Update docs** when behaviour changes: README, `CHANGELOG.md`, and any
   affected file under `docs/`.

## Code style

- TypeScript/React for the frontend, Rust for the native layer; match the
  style of the surrounding code.
- Keep scheduling, timing, and statistics logic in pure engine modules
  (`src/engine/`) so it stays testable without the UI.
- Parameterize all SQL; never interpolate user input into queries. Backup
  restore identifiers must stay within the hardcoded allowlists.
- The translator's bundled Bergamot models are fetched at build time by
  `scripts/fetch-bergamot.mjs` with pinned SHA-256 hashes; never commit
  model binaries, and bump the pins deliberately when they change.
- English UI text; user content (subjects, tasks, notes) may be in any
  language, so keep layouts tolerant of long text and RTL content.

## Reporting bugs and requesting features

Use the issue templates — they ask for the version, platform, and steps needed
to reproduce. Please remove personal data (real task names, backups, API keys,
screenshots with private content) from anything you attach.

For security vulnerabilities, do **not** open a public issue; follow
[SECURITY.md](SECURITY.md) instead.

## License

By contributing, you agree that your contributions are licensed under the
[MIT License](LICENSE).
