# StudyFlow — Technical Roadmap

**Baseline commit:** c1566a55dc0e47b1517ae5570b136b2a8bdf7ecb (v0.5.0 feature baseline)  
**Current app version:** 0.5.0  
**Target:** v0.6.0–v0.8.0  
**Status:** v0.5.0 remains the current app version. The v0.6.0 capabilities Flowtime, Energy Levels, Rescue Mode, missed-work replanning, and Planned Rest / Exception Days are merged into `main`; Weekly Insights remains planned.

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
| src/engine/energy.js | Deterministic daily energy-fit ranking and explainable task suggestions |
| src/engine/rescue.js | Single-action recovery proposal using current availability and existing busy blocks |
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
- Main ships migrations 001 (initial schema), 002 (exam-topic linkage), 003 (Resume Points and Brain Dump), and 004 (Planned Rest / Exception Day markers).
- Focus live/recovery snapshot is in local storage; completed sessions are in SQLite.
- Soundscape profile and volume preferences are stored locally.
- Workspace backup is versioned JSON; restore uses a native SQLite transaction.

### Current build/verification
- PR #7 (in-app Focus/Break completion chime) is merged. The chime uses Web Audio and is not a guaranteed background/closed-app alarm.
- PR #9 (offline Quick Capture) is merged as `37f77d25`; CI passed 45/45 Node tests on Windows and Android.
- PR #11 (Resume Points + Brain Dump) is merged as `6c20d8be`. CI passed 49/49 Node tests on both platforms; Windows also passed the SQLite migration/relationship smoke test:
  - Windows: [51786468076](https://github.com/Msrfr4/StudyFlow/actions/runs/51786468076)
  - Android: [51786468250](https://github.com/Msrfr4/StudyFlow/actions/runs/51786468250)
- PR #12 (Minimal Focus) is merged as `c1566a55`. CI passed 49/49 Node tests on both platforms, verified the installer/APK outputs, and uploaded artifacts:
  - Windows: [51788280464](https://github.com/Msrfr4/StudyFlow/actions/runs/51788280464)
  - Android: [51788280445](https://github.com/Msrfr4/StudyFlow/actions/runs/51788280445)
- These are CI build artifacts, not proof of physical-device installation, packaged-app runtime, or manual visual QA.
- Workflows still use `npm install`; no package lockfile is committed. Add and review a lockfile before switching both workflows to `npm ci`.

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

### Migration 003 — capture and resume data (shipped in v0.5.0 / PR #11)

Implemented schema:
- `task_resume_points`: one current editable note per task, keyed by task ID and cascaded when its task is deleted.
- `brain_dump_items`: stable ID, content, timestamps, open/resolved/converted state, and optional `created_task_id` reference.
- Indexes support ordering open Brain Dump items and recently updated Resume Points.

The implementation intentionally stores one current Resume Point per task rather than a note history. Brain Dump conversion uses a stable task ID so retrying a conversion does not create duplicate tasks. Migration and backup/restore smoke tests pass.

### Focus persistence review

Before Flowtime/native background timing:
- Define one canonical timer domain model.
- Keep wall-clock timestamps and verified elapsed durations.
- Specify behavior after process restart, device sleep, app background, and timezone changes.
- Do not rely only on React render ticks.
- Distinguish countdown modes with target from open-ended Flowtime.
- Persist each completed session once and make completion idempotent.
- Keep notification dismissal separate from session-completed state.

### Migration 004 — planned rest and exception days

Implemented and merged in PR #19 (`54aeac2a`):
- Add `study_day_markers` keyed by the user's local calendar date, with `rest` or `exception` type and an optional note.
- Old version-1 backups restore with an empty marker table; new backups round-trip the markers.
- Do not add focus records or alter completed sessions when a date is marked.
- Keep the table independent of tasks and sessions so deleting unrelated study records cannot delete a user's date marker.

Keep inputs compact. Do not store opaque AI scores as source of truth.

### Backup compatibility

Every migration updates:
- backup export table list and format version/optional-field handling;
- restore allow-list/column mapping in Rust;
- Python SQLite smoke tests;
- backward-compatibility tests for old backups.

Never silently discard a new table during restore.

## 5. v0.5.0 — Focus & Flow (shipped baseline)

Release scope completed:
- PR #9 — Quick Capture, offline Arabic/English one-line task capture.
- PR #11 — Resume Points, Dashboard “Pick up where you left off”, Brain Dump capture/inbox/conversion, migration 003, and backup compatibility.
- PR #12 — Minimal Focus with shared timer state, Escape/visible exit, and responsive desktop/mobile layout.
- PR #7 — in-app completion chime for Focus and Break countdowns.

CI acceptance:
- Windows x64 and Android ARM64 PR workflows passed.
- The latest PRs report 49/49 Node tests passing on both platforms.
- Windows SQLite smoke tests include migration 003, Resume Point task cascade, Brain Dump task reference, subtask cascade, and exam-topic SET NULL behavior.
- Physical-device install, app lifecycle, and full visual QA remain outstanding.

Remaining v0.5 engineering hygiene:
- Commit a reviewed `package-lock.json` and only then move CI from `npm install` to `npm ci`.
- Keep manual runtime QA as a release checklist, not an assumed CI result.

### Native/background timer notifications — follow-up moved to v0.6.0
- Keep the current Web Audio chime as the in-app fallback.
- Add enabled/disabled and volume preferences.
- Select a typed platform notification adapter after verifying Tauri notification support and Android permissions.
- Do not add a foreground service or exact alarm without a focused design and permission/policy review.
- Schedule against a trusted target timestamp; cancel/reschedule on pause, resume, discard, and duration changes.
- Reconcile pending notification after process restart/recovery.

Manual QA matrix:
- Windows foreground, minimized, app closed, notifications disabled, sleep/resume.
- Android foreground, background, screen lock, permission granted/denied, battery optimization, force-stop.
- State exactly which scenarios are supported. Force-stop may prevent delivery; never promise alarms in that state.

## 6. v0.6.0 sequence — Adaptive Study

### Flowtime — merged in PR #14
- Store mode = flowtime with target_minutes = 0; do not invent a countdown target.
- Elapsed time is open-ended and the user ends the session manually.
- Pause/checkpoint/recovery use verified timestamps without clamping to a countdown target.
- Break suggestion: after 15 minutes, 5 minutes per complete 25-minute focus interval, minimum 5 and maximum 20; user can adjust or dismiss.
- Automated tests cover no-target elapsed time, checkpoint, recovery, and break-suggestion boundaries.
- Windows/Android CI builds and tests passed on main; physical-device runtime verification remains outstanding.

### Energy selection — merged in PR #15 as `9bf9ac4f`; Windows/Android CI passed
- Daily High / Medium / Low choice is stored locally per device date in local storage; no SQLite migration is required.
- Pure JavaScript ranking scores remaining effort, priority, and deadline urgency with deterministic, documented rules.
- Critical tasks and tasks due within 48 hours are protected ahead of energy-fit suggestions, including at Low energy.
- Each suggestion includes a plain-language fit label and explanation.
- The Dashboard keeps the existing full priorities list; energy suggestions are additive and never mutate the task or calendar.
- Automated fixtures compare all three levels, critical and near-deadline protection, filtering, reason text, and deterministic ordering.

### Rescue Mode — merged in PR #16 as `999c99b3`; Windows/Android CI passed
- Generate one achievable recovery proposal using remaining effort, priority, deadline urgency, and the next free window in the configured availability.
- Default to 15–20 minutes; allow shorter actions when the task or free window is shorter.
- Respect lectures and every existing planned block, including manual and locked blocks.
- Offer one primary action only; if the highest-ranked task cannot fit, choose the next highest-ranked feasible task.
- The proposal is read-only. Dismissal changes no task or calendar record; opening it in Focus Room prepares a paused timer without silently starting it.
- Automated tests cover no tasks, no available time, critical and near-deadline tasks, short capacity, busy-block preservation, low energy, and deterministic output.

### Missed-work rescheduling — merged in PR #18 as `b5c5da6e`; Windows/Android CI passed
- Reuse `generateStudyWeek`; the feature adds a read-only missed-work proposal builder, not a second scheduler.
- Offer today-only and next-seven-days horizons, starting at the current time rather than scheduling earlier hours.
- Detect unfinished overdue tasks and tasks with missed unfinished study blocks; include relevant future generated work linked to those tasks/topics in the proposal.
- Preview missed items, every relevant generated session's before/after state, newly placed work, and work that still cannot fit.
- Replace only generated study blocks linked to replanned work (and their associated generated breaks); preserve unlinked/unrelated generated blocks, manual, locked, completed, cancelled, and currently-running blocks. Apply the explicit replacement-ID set in one native SQLite transaction.
- Discarding the preview changes no records.

### Planned rest and exception days — merged in PR #19 (`54aeac2a`)
- Study day: a local calendar date with at least one completed Pomodoro, Deep Work, or Flowtime session with verified elapsed seconds.
- Planned Rest: an intentional user-selected recovery date. It preserves an existing continuity streak but never increments study-day count, focus time, or completed sessions.
- Exception Day: a user-marked interruption such as travel or an unexpected commitment. It also preserves continuity without inventing study activity.
- Unmarked missed day: breaks continuity. Missed dates are never auto-labelled.
- A day with completed focus activity remains a Study day even if a marker exists for that date.
- An unmarked current day is shown as Today open; the previous streak remains active until the day is completed or receives a marker. Unmarked past dates are Missed.
- Users can create, edit, and remove markers, add an optional note, see upcoming marked days, and inspect every date included in the current streak.
- A rest/exception marker before the first verified study day does not bootstrap or extend a streak backward.
- Marker dates use device-local calendar dates and are included in backups.
- Tests cover actual activity, both marker types, missed days, open today, marker-only runs, month/year boundaries, and invalid inputs.
- CI on feature commit `ef7595d8` passed 108/108 Node tests on both platforms; Windows also passed the SQLite migration smoke test. Windows NSIS and Android ARM64 APK artifacts were built and uploaded:
  - Windows: [51827131636](https://github.com/Msrfr4/StudyFlow/actions/runs/51827131636)
  - Android: [51827131596](https://github.com/Msrfr4/StudyFlow/actions/runs/51827131596)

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
