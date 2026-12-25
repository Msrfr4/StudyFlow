# StudyFlow — Technical Roadmap

**Baseline commit:** 37f77d25ed7441b887134c9a30c117d9055935b5  
**Current app version:** 0.4.0  
**Target:** v0.5.0–v0.8.0  
**Status:** Engineering plan, not a statement that future features are already implemented.

## 1. Current architecture

### Runtime stack
- Tauri 2 desktop/mobile shell.
- React 19 + TypeScript frontend.
- Rust native commands and plugins.
- SQLite via Tauri SQL plugin plus Rust rusqlite for transactional native operations.
- JavaScript modules under src/engine for deterministic business logic.
- Vite build.
- GitHub Actions for Windows x64 NSIS and Android ARM64 debug APK.

### Current source boundaries

| Location | Responsibility |
|---|---|
| src/App.tsx | App state, page navigation, event handlers, page components; currently too concentrated |
| src/lib/db.ts | SQLite access, CRUD, settings, sessions, workspace backup/restore |
| src/lib/types.ts | Shared domain types |
| src/engine/scheduler.js | Task/topic ranking and day/week plan generation |
| src/engine/focus.js | Timestamp-based elapsed/checkpoint/recovery helpers |
| src/engine/soundscape.js | Locally generated ambience |
| src/engine/timer-alert.js | Locally generated focus/break completion chime |
| src/engine/quick-capture.js | Offline Arabic/English task and date parser |
| src/features/QuickCapture.tsx | Dashboard one-line task capture UI |
| src-tauri/src/lib.rs | Tauri setup, migrations, transactional plan application and backup restore |
| src-tauri/src/connections.rs | Allow-listed external URL opening and connectivity probe |
| src-tauri/migrations | Ordered SQLite migrations |
| .github/workflows | Windows and Android CI test/build pipelines |

### Current storage
- Main records are in studyflow.db in each app's private application-config directory.
- Windows and Android currently maintain separate databases; there is no sync layer.
- Current schema migrations: 001 initial schema, 002 exam-topic linkage.
- Focus live/recovery snapshot is in local storage; completed sessions are in SQLite.
- Soundscape profile and volume preferences are stored locally.
- Workspace backup is versioned JSON; restore uses a native SQLite transaction.

### Current build/verification
- PR #7 (timer completion chime) merged into main as 2f926531.
- Pull-request CI passed:
  - Android run: https://github.com/Msrfr4/StudyFlow/actions/runs/51740517651
  - Windows run: https://github.com/Msrfr4/StudyFlow/actions/runs/51740517570
- Both PR workflows ran tests and produced Windows installer / Android ARM64 APK artifacts.
- CI artifacts are not proof of physical-device installation or manual QA.
- A post-merge push build was triggered; check latest Actions status before release.
- Workflows currently use npm install because no package lockfile is present. Add a reviewed lockfile before switching both workflows to npm ci.

- PR #9 (offline Quick Capture) merged into main as `37f77d25`.
- PR #9 CI passed on both platforms with 45/45 Node tests and generated artifacts:
  - Windows: [51782715335](https://github.com/Msrfr4/StudyFlow/actions/runs/51782715335) — NSIS installer/executable artifact `StudyFlow-Windows-x64`.
  - Android: [51782715312](https://github.com/Msrfr4/StudyFlow/actions/runs/51782715312) — ARM64 debug APK artifact `StudyFlow-Android-APK`.
- Quick Capture has no database migration; it uses the existing `saveTask` repository path.

## 2. Architecture rules

1. Do not rewrite src/App.tsx wholesale. Extract feature modules incrementally behind stable props/hooks.
2. Keep business rules in pure src/engine modules where possible, with tests independent of React/Tauri.
3. Keep database calls inside src/lib data-access modules or narrow native commands. Components must not build ad-hoc SQL.
4. Every schema change is a new ordered migration. Never edit 001 or 002 after shipping.
5. Preserve transactional guarantees around plan application and restore.
6. Never expose arbitrary SQL, shell execution, file-system access, or unrestricted URL launching to AI tools.
7. Keep core data local. External AI/remote connector must be explicit opt-in with a data-sharing explanation.
8. Keep platform-specific notifications, secure storage, and lifecycle behavior behind typed adapters.
9. Keep provider-specific AI details behind an adapter; planner/task domain must not know the vendor.
10. Treat backups, AI output, remote commands, and MCP input as untrusted; validate shape, size, ownership, and allowed operations.

## 3. Suggested code organization

Adopt gradually; do not move files just to match this tree.

- app/: AppShell and navigation.
- features/dashboard/
- features/tasks/: QuickCapture and taskParser.
- features/focus/: FocusRoom, FocusMinimalView, useFocusTimer, timerState, brainDump.
- features/planner/
- features/insights/
- features/settings/
- engine/: scheduler, focus, flowtime, energy-recommendations, rescue-mode, streaks.
- lib/: db, repositories, types, platform/notifications, platform/secure-storage, ai/provider, ai/context-policy.

Extract a module when a feature needs a stable boundary or a test becomes materially simpler.

## 4. Data model and migrations

### Migration 003 — capture and resume data (v0.5.0)

Candidate schema:
- Add resume_note and resume_updated_at to tasks, or a separate task_resume_points table if history will be visible.
- Add brain_dump_items with stable ID, content, created/updated timestamps, open/resolved/converted state, and optional created_task_id.
- Add indexes for open Brain Dump items and task update ordering.

Recommendation: start with one current resume note per task plus a simple Brain Dump inbox. Do not add note version history until there is a real UI need.

### Focus persistence review

Before Flowtime/native background timing:
- Define one canonical timer domain model.
- Keep wall-clock timestamps and verified elapsed durations.
- Specify behavior after process restart, device sleep, app background, and timezone changes.
- Do not rely only on React render ticks.
- Distinguish countdown modes with target from open-ended Flowtime.
- Persist each completed session once and make completion idempotent.
- Keep notification dismissal separate from session-completed state.

### Migration 004 — adaptive planning/rest days (v0.6.0)

Candidate data:
- daily energy selection (date + level);
- planned rest/exception dates (date + type + optional note);
- optional recommendation reason metadata only if needed for explainability.

Keep inputs compact. Do not store opaque AI scores as source of truth.

### Backup compatibility

Every migration updates:
- backup export table list and format version/optional-field handling;
- restore allow-list/column mapping in Rust;
- Python SQLite smoke tests;
- backward-compatibility tests for old backups.

Never silently discard a new table during restore.

## 5. v0.5.0 sequence — Focus & Flow

### PR 1 — Stabilize baseline
- Verify latest main push workflows after PR #7.
- Add package-lock.json with intended Node version and reviewed dependency tree.
- Switch Windows and Android workflows from npm install to npm ci only after lockfile is committed and tested.
- Update test report with CI builds and manual QA gaps.
- Keep current app version at 0.4.0 until the v0.5 release candidate is complete.

### PR 2 — Quick Capture (completed in PR #9; merged as `37f77d25`)
- Implemented parser as a pure offline module.
- Input: raw text, current local date/time, locale/timezone.
- Output: title, optional due date/time, confidence, clarification needed.
- No AI for simple input.
- Normalize Arabic-Indic and Western digits.
- Treat “بكرة 7” as ambiguous if AM/PM cannot safely be resolved.
- Keep parse separate from save; preview never creates a record.
- Initial UI is on Dashboard; a global navigation shortcut remains a possible refinement.

Tests passed in CI (45/45 total Node tests on Windows and Android), including Arabic/English, today/tomorrow/weekday expressions, 7am/7pm/ambiguous 7, Arabic-Indic digits, date-only deadlines, invalid time, and empty input. Multi-timezone behavior beyond the CI runner still needs dedicated regression coverage.

### PR 3 — Resume Point and Brain Dump
- Add migration 003.
- Add typed repository functions in src/lib/db.ts.
- Add Resume Point editor to Task details.
- Add Dashboard “Pick up where you left off” card.
- Add Brain Dump capture to Focus Room and a review inbox.
- Add one-click conversion to Task.
- Include all data in backup/restore.

Tests: empty/v2 migration, create/edit/clear note, save/list/resolve/convert dump, duplicate conversion retry, old backup restore, new backup round-trip.

### PR 4 — Minimal Focus
- Extract timer state/UI enough to support minimal presentation.
- Show one task, timer, Pause/Resume, Finish, Brain Dump only.
- Keep app-level timer state alive when focus view is hidden.
- Preserve keyboard/touch controls.
- Test navigation without timer reset.

### PR 5 — Alarm preferences/native notifications
- Keep current Web Audio chime as in-app fallback.
- Add enabled/disabled and volume preferences.
- Define typed notification adapter and platform implementations.
- Verify Tauri notification plugin support and Android permission behavior before selecting the exact plugin/API.
- Do not add foreground service or exact alarm without a focused design and permission/policy review.
- Schedule against trusted target timestamp; cancel/reschedule on pause, resume, discard, duration changes.
- Reconcile pending notification after process restart/recovery.

Manual QA matrix:
- Windows foreground, minimized, app closed, notifications disabled, sleep/resume.
- Android foreground, background, screen lock, permission granted/denied, battery optimization, force-stop.
- State exactly which scenarios are supported. Force-stop may prevent delivery; never promise alarms in that state.

## 6. v0.6.0 sequence — Adaptive Study

### Flowtime
- Extend timer domain model; don't model Flowtime as an enormous countdown.
- Store mode = flowtime.
- User ends session manually.
- Derive break suggestion from verified elapsed time with a documented deterministic function.
- Test short/long/paused/resumed/recovered/manual finish.

### Energy selection
- Store one optional energy level per local date.
- Implement rule-based ranking in pure engine module.
- Energy is suitability, not replacement for task priority/deadline.
- Include “why this task” reason.
- Keep critical work visible at Low energy.
- Compare High/Medium/Low fixtures.

### Rescue Mode
- Generate one small proposal using remaining time and task value.
- Default to 15–20 minutes, allow shorter if appropriate.
- Separate recommendation from plan mutation.
- Never delete, downgrade, or reschedule the entire backlog.

### Missed-work rescheduling
- Reuse generateStudyWeek and existing atomic apply command where suitable.
- Add a proposal builder, not a second scheduler.
- Preserve manual/locked blocks and fixed lectures/events.
- Preview moved/retained/unscheduled work.
- Require Apply to mutate.

### Rest days/streaks
Define:
- Study day: day with verified completed focus work.
- Planned rest: user-selected; preserves continuity but does not increase study days/focus time.
- Exception day: user-marked interruption; preserves continuity under a documented policy.
- Unmarked missed day: no study and no rest marker.
Unit-test sequences across weeks/month/year boundaries.

### Weekly Insights
- Build from records, not inferred activity.
- Show plan-vs-actual only when both datasets exist.
- Provide deterministic observations with transparent inputs.
- Never send data externally for local insights.

## 7. v0.7.0 sequence — AI and Muse

### AI provider abstraction
Provider responsibilities: provider/model identity, capabilities, normalized request/response, cancellation/timeout, safe errors, and usage/cost metadata where available.

Flow:
1. UI calls a local AI service.
2. Service constructs minimum required context.
3. Credentials are retrieved from secure storage.
4. Provider adapter sends request.
5. Output is validated before display or conversion into a proposed action.

Do not let a model issue raw database queries or arbitrary Tauri commands.

### Secure credential storage
Investigate Windows Credential Manager and Android Keystore-backed storage, using a narrow adapter or native command. Never store API keys in localStorage, SQLite settings, exported backup, frontend source, embedded frontend environment variables, or logs.

Explain that provider requests send submitted prompt/context to that provider.

### Muse remote-control architecture — decision required

Muse runs outside the local device. It cannot directly read private SQLite or call localhost on the user's PC/phone.

Candidate design:
1. Public HTTPS REST/MCP gateway exposes documented StudyFlow tools.
2. User connects and pairs one or more devices.
3. Running StudyFlow app opens outbound authenticated WebSocket or polling connection to a relay.
4. Gateway validates the Muse request, checks scopes, assigns expiry/idempotency key, and queues command.
5. Local app validates again and executes through repositories/engines.
6. App returns structured result through relay. Short-lived command/response payloads are deleted under a documented retention policy.

This avoids exposing SQLite or opening inbound device ports. The relay still temporarily handles command and response data; disclose this. A self-hosted gateway can be considered later.

### MCP/REST tool rules
- Typed domain-level tools only.
- Separate read and write tools/scopes.
- Schedule generation is proposal/read; applying is a separate write.
- Fresh approval for destructive/high-impact writes.
- Exclude delete-all, backup restore, arbitrary settings mutation, shell, arbitrary SQL, file access, and arbitrary URL tools.
- Add validation, input size limits, rate limits, expiry, idempotency, audit entries, and device revocation.
- Return explicit unavailable status when device is offline or app is not running.

### Meta/Muse dependency
Before calling it a committed feature:
- Verify Muse is available for the user's actual account and region.
- Verify custom connector setup accepts the proposed API/MCP endpoint.
- Distinguish user-created custom connector from an approved/listed connector.
- Review current Meta requirements, tool annotations, privacy disclosures, test-account requirements, and early-access status.

Meta documents a connector developer preview/early-access program and a separate user-created custom connector path. Meta says custom connectors are not reviewed by Meta. Neither public listing nor approval should be promised.

References:
- https://dev.meta.ai/products/connectors
- https://platform.muse.ai/docs
- https://www.meta.com/en-gb/help/superintelligence/1687253048996149/

## 8. v0.8.0 sequence — Polish

- Smart Dashboard “next best action” using local rules and transparent reason codes.
- Weekly/monthly insights with drill-down to sessions/tasks.
- Keyboard shortcuts for core Windows actions.
- Optional system tray only after lifecycle behavior is stable.
- Android navigation/touch ergonomics and compact layouts.
- Theme, empty-state, motion, and responsive polish.
- Accessibility review: keyboard focus, screen-reader labels, contrast, reduced motion.
- Avoid widgets competing with the primary action.

## 9. Security/privacy checklist

Local data:
- Keep academic data local unless user activates external provider/connector.
- Encrypt transport for remote communication.
- Provide disconnect/revoke path.
- Exclude API secrets from backups.
- Minimize data copied externally.

Remote control:
- Strong pairing/authentication.
- Read-only scope separate from write scope.
- User-visible audit trail.
- Expiry and replay protection.
- Idempotency for retryable writes.
- Server and device both validate commands.
- No arbitrary SQL, shell, file, or URL tools.
- Clear “device offline/app not running” state.
- No hidden or background high-impact changes.

AI:
- Treat model output as untrusted.
- Validate schema.
- Require approval before mutation.
- Make external data sharing explicit.
- No secrets/private data in logs.
- AI failure does not affect offline core.

## 10. CI, tests, release engineering

Baseline checks for every PR:
- npm test
- npm run build
- python tests/sqlite_smoke_test.py
- Windows GitHub Actions build.
- Android ARM64 GitHub Actions build.
- Inspect workflow artifact presence and output.

Additional checks:
- Migration from empty schema and each supported previous schema.
- Backup/restore round-trip including old backups.
- TZ matrix: UTC, Africa/Cairo, and a western timezone.
- Timer state-machine tests: start/pause/resume/finish/recovery/restart.
- Arabic/English parser fixtures.
- Notification permission/lifecycle manual QA.
- MCP authorization/idempotency/replay/expiry/revocation tests.
- Provider mocks; no paid API call in CI.

Release engineering:
- Add package-lock.json; then switch workflows to npm ci.
- Keep Node version consistent across workflows.
- Update version consistently in package.json, src-tauri/Cargo.toml, src-tauri/tauri.conf.json, and generated metadata as required.
- Keep release signing separate from debug CI signing. Public Android release needs a persistent owner-controlled keystore.
- Do not promise update-over-install for debug APK unless signing key matches.
- Keep README, changelog, and test report aligned.

## 11. PR slicing and merge policy

- One user-visible feature or one cross-cutting capability per PR.
- Include migrations/tests in the feature PR.
- Do not mix UI polish with schema changes unless inseparable.
- Keep AI/Muse infrastructure out of v0.5 scope.
- Require stated acceptance criteria, passing tests, Windows/Android builds, migration/backup tests, privacy review for external data, and manual QA before marking a release feature verified.
- Squash merge by default.

## 12. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Quick Capture misreads Arabic/ambiguous time | Offline parser, confidence/clarification, never silently guess |
| New fields break backups | Ordered migrations, old-backup tests, transactional restore |
| Timer differs in background | Native adapter, lifecycle matrix, truthful support statement |
| Energy logic hides urgent work | Deadline floor and explainable-score tests |
| Rescue Mode becomes second scheduler | Reuse engine; one small proposal |
| Streaks misrepresent real study | Separate continuity streak from study-day count |
| AI sends private data unexpectedly | Explicit consent and minimal context |
| Muse cannot reach local device | Authenticated outbound relay; clear offline state |
| Muse unavailable in user's market/account | Verify actual access before depending on it |
| Monolithic UI slows changes | Incremental extraction, small PRs |
| No lockfile causes dependency drift | Commit lockfile and use npm ci |
| Debug APK mistaken for production | Label debug build; persistent release key is separate |

## 13. Release acceptance checklist

A release candidate is ready only when:
- Requirements in the milestone are complete with linked tests.
- Existing data is preserved through migration and backup/restore.
- Offline core paths work.
- CI builds Windows and Android.
- At least one real Windows install/runtime smoke test is complete.
- At least one supported Android phone install/runtime smoke test is complete.
- Timer/notification/lifecycle claims match platform testing.
- Security review is complete for providers, relay, or connector.
- README, changelog, requirements, and test report agree on shipped scope.
