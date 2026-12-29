# Security Policy

## Supported versions

StudyFlow is a small, actively developed project. Security fixes are applied
to the latest release and the `main` branch; older versions are not patched.

| Version | Supported |
| --- | --- |
| Latest release | ✅ |
| Older releases | ❌ |

## Reporting a vulnerability

Please **do not open a public issue** for a security vulnerability.

Instead, report it privately through GitHub: go to the repository's
**Security** tab and choose **Report a vulnerability** (private vulnerability
reporting), if available. Include:

- A description of the issue and its impact
- Steps to reproduce, or a proof of concept
- The StudyFlow version and platform (Windows/Android) you tested
- Any suggested fix, if you have one

Please do not include real personal data, workspace backups, or live API keys
in your report — redact them or use synthetic examples.

You can expect an acknowledgement within a few days. Once a fix is ready, it
will ship in a new release and the report will be credited (unless you prefer
to remain anonymous).

## Security model — what to keep in mind

- **Local-first.** Study data is stored in a SQLite database on the user's
  device. There is no StudyFlow server and no user account, so there is no
  central database to breach.
- **Translator network surface.** Online translation sends the text being
  translated to MyMemory (`api.mymemory.translated.net`), single-word
  dictionary lookups go to `api.dictionaryapi.dev`, and offline language
  packs are downloaded from Mozilla's model registry on
  `storage.googleapis.com` with SHA-256 verification. English ↔ Arabic
  models are bundled at build time by `scripts/fetch-bergamot.mjs`, which
  pins and hash-verifies every file. Reports that study data (tasks,
  exams, focus history) is sent to any of these endpoints are treated as
  high severity.
- **Backups are user-controlled files.** A workspace backup contains the
  user's study data in plain JSON. Treat backup files as sensitive; restore
  validates the format and applies changes in a single transaction with
  hardcoded table/column allowlists.
- **Backups are user-controlled files.** A plain workspace backup contains
  the user's study data in plain JSON — treat it as sensitive. The optional
  encrypted backup wraps the same snapshot in AES-256-GCM with a key derived
  from the user's password via Argon2id (19 MiB, 2 iterations, parallelism 1,
  fresh 32-byte salt and 12-byte nonce per file); the envelope header is
  authenticated as GCM additional data, so header or ciphertext tampering and
  wrong passwords all fail decryption indistinguishably. The password is held
  in memory only and never stored; there is no recovery for a forgotten
  password. Restore validates the format and applies changes in a single
  transaction with hardcoded table/column allowlists.
- **Manual update check only.** Settings → Updates queries
  `api.github.com` for the latest release of this repository and can open
  that release page in the browser (the native URL opener allowlists only
  this repository's Releases paths on github.com). Nothing is downloaded or
  installed automatically.
- **Unsigned/debug-signed builds.** The Windows installer is currently
  unsigned — no code-signing certificate has been bought — so SmartScreen
  may warn ("Windows protected your PC" → More info → Run anyway). The
  Android APK is debug-signed for sideloading. Only install builds obtained from this repository's Releases
  page or its GitHub Actions artifacts, and verify you are on the genuine
  repository before bypassing any OS warning.
- **No secrets in the repo.** API keys, tokens, and signing keystores must
  never be committed. If you find one, report it privately as above so it can
  be rotated.
