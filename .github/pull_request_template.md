## Summary

<!-- What does this change do, and why? Link the related issue: Closes #123 -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor / internal cleanup
- [ ] Documentation
- [ ] Build / CI

## How it was tested

<!-- Commands run and results. Be specific; "it builds" is not the same as
     "the packaged app was run". State plainly what was not verified. -->

- [ ] `npm test` passes
- [ ] `npm run build` passes
- [ ] Windows: verified in the desktop app (or N/A — explain)
- [ ] Android: verified on device/emulator or via CI APK (or N/A — explain)

## Screenshots

<!-- Required for UI changes: before/after, desktop and mobile widths where
     relevant. Remove any personal data from screenshots. -->

## Checklist

- [ ] Existing user data and backups are preserved (migrations added if the
      schema changed; restore remains transactional)
- [ ] The offline core still works with no account and no internet
- [ ] No secrets, API keys, tokens, keystores, personal data, or
      machine-specific absolute paths are included in this change
- [ ] The Gemini API key remains session-memory only (if AI code was touched)
- [ ] Docs updated where behaviour changed (README / CHANGELOG / `docs/`)
- [ ] The change is focused — no unrelated refactors or formatting churn
