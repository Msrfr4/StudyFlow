# StudyFlow — Product Requirements

**Status:** v0.5.0 remains the current app version; v0.6.0 Flowtime, Energy, Rescue, missed-work replanning, and rest/exception-day continuity are merged  
**Baseline:** main after PR #19 squash merge (commit `54aeac2a`)  
**Planning horizon:** v0.6.0–v0.8.0

This is the product source of truth for the next development cycle. It separates verified current behavior from proposed work. A roadmap item is not shipped until its acceptance criteria pass and the change is merged.

## 1. Product vision

StudyFlow helps a student decide what to work on, begin with very little friction, stay focused, recover gracefully when a day goes off plan, and understand progress over time.

**Core promise: Open StudyFlow, know the next useful step, start quickly, and return easily after interruptions.**

### Product principles

1. Local-first by default. Academic records remain on the device unless the user explicitly enables a feature that needs external processing or sync.
2. Offline-capable core. Task capture, focus sessions, saved stopping points, Brain Dump, and local planning work without an internet connection.
3. Low-friction, not low-control. Defaults reduce effort, while users can inspect and override recommendations.
4. No shame-based productivity. Missed tasks are planning information, not a reason to punish the user with red dashboards or impossible catch-up plans.
5. AI is optional. Core workflows remain useful without a model, API key, or paid subscription.
6. Human approval for consequential changes. AI may prepare a plan; the user decides whether to apply it.
7. Cross-platform by design. Core features are designed for Windows and Android, with platform-specific behavior isolated behind adapters.
8. Honest state. Distinguish completed, interrupted, paused, missed, deferred, and rest days. Never fabricate focus time or claim an action succeeded before the local app confirms it.
9. Calm visual hierarchy. During focus, remove decisions and distractions rather than adding more widgets.

## 2. Verified current baseline

### Implemented today

- Tauri 2 shell with React + TypeScript frontend, Rust native layer, and SQLite persistence.
- Windows x64 NSIS installer workflow and Android ARM64 debug APK workflow.
- Dashboard summaries for tasks, subjects, exams, and focus.
- One-line offline Quick Capture on Dashboard; parser supports common Arabic/English dates and weekdays, Arabic-Indic digits, and explicit AM/PM clarification for ambiguous times.
- Subject and task management, including subtasks.
- Exam dates and exam-topic tracking.
- Weekly lecture timetable.
- Daily and seven-day planning, availability windows, busy-time exclusion, priorities, split sessions, breaks, and capacity limits.
- Daily High / Medium / Low energy selection with deterministic, offline task-fit suggestions and explanations; critical and near-deadline work remains protected (merged in PR #15).
- Open-ended Flowtime with timestamp-based pause, checkpoint, and recovery (merged in PR #14).
- Rescue Mode, which proposes one achievable read-only recovery action (merged in PR #16).
- Preview-first missed-work replanning for today or the next seven days, preserving manual, locked, completed, cancelled, running, and unrelated blocks (merged in PR #18).
- Planned Rest and Exception Day markers with honest continuity-streak calculations, editable notes, a five-week activity grid, and backup/restore compatibility (merged in PR #19).
- Generated schedule proposals can be reviewed before application; native plan application uses a SQLite transaction and preserves locked/manual blocks.
- Focus timer with Pomodoro, Deep Work, Short Break, and Long Break; 25/40/50/60-minute focus presets; pause/resume; timestamp-based elapsed-time and recovery.
- A locally generated three-note completion chime for focus and break countdowns. This is an in-app Web Audio alert, not a guaranteed OS alarm when Android is backgrounded or the app is closed.
- Per-task Resume Points, surfaced from task details, Focus Room capture, and the Dashboard return-to-study card; included in local backup/restore (migration 003).
- Focus Room Brain Dump, which captures thoughts without pausing the timer and exposes an inbox on Dashboard for resolving or converting entries into tasks.
- Minimal Focus presentation, which hides navigation and secondary panels while retaining the active task, shared timer, Resume Point, Brain Dump, and an explicit exit control.
- Focus Room soundscapes synthesized locally, with profile and volume controls.
- Habits and daily completion tracking.
- Analytics from saved focus sessions.
- Dark/light themes and local JSON backup/restore.
- Account-free Profile & Connections page with connectivity status and browser shortcuts for YouTube Music and Google Calendar.

### Not implemented today

- Configurable alert enable/disable, volume and test-sound preferences, plus guaranteed native/background timer notifications.
- Advanced weekly insight recommendations.
- AI provider integration inside StudyFlow.
- Muse Connector, MCP server, remote API, or remote control.
- Cloud sync between Windows and Android.
- Google Calendar synchronization (the existing card is a browser shortcut only).

### Important architectural facts

- SQLite is in each app installation's private application-config storage. Windows and Android currently have separate local databases; there is no cross-device sync.
- Main ships migrations 001 (initial schema), 002 (exam-topic linkage), 003 (Resume Points and Brain Dump), and 004 (study-day markers). New schema changes must use new migrations; never edit a shipped migration.
- Focus live/recovery snapshot is currently stored in local storage, while completed focus sessions are persisted in SQLite.
- The scheduler is deterministic JavaScript in src/engine/scheduler.js. It proposes work and does not directly mutate the calendar.
- UI pages and state orchestration are concentrated in src/App.tsx. Extract modules incrementally; do not replace the app shell in one risky rewrite.
- Default Tauri capability grants core and SQL permissions only. Native capabilities must be added narrowly when needed.
- Google OAuth sign-in was removed. The core product does not require a Google account.

## 3. Primary user jobs

1. “I have a thought or assignment; let me save it before I forget.”
2. “I am returning to a task; remind me where I stopped.”
3. “I want to focus on one thing, not stare at my entire workload.”
4. “My day changed; help me make a realistic new plan.”
5. “I have low energy; suggest a smaller but still useful action.”
6. “I want an assistant to help manage my study system, but I still own the data and approve changes.”

## 4. Product requirements and acceptance criteria

### 4.1 Quick Capture — P0, v0.5.0 (implemented in PR #9)

**Status:** Implemented and merged in PR #9. It is available on the Dashboard and saves directly through the existing local task repository without a database migration.

Create a useful task without opening a multi-field form.

Requirements:
- Provide a one-line Quick Capture input on the Dashboard. A global navigation shortcut is a follow-up refinement, not part of this first implementation slice.
- Accept examples such as “شيت 3 بكرة 7”, “Revise lecture 4 tomorrow at 7pm”, or simply “Read chapter 2”.
- Parse title and clearly recognized date/time locally, without network or AI.
- Show a compact preview when date/time is inferred.
- Ambiguous times such as “7” without sufficient context must be confirmed; never silently guess AM/PM.
- Save a title-only task when no date/time is supplied.
- Support Arabic and English expressions, device-local date/time interpretation (including Africa/Cairo when that is the device timezone), Western and Arabic-Indic digits, and unambiguous timestamp persistence.
- Preserve original input for correction and prevent duplicate creation on retry/double-submit.

Acceptance:
- A simple title is saved in one interaction.
- Unambiguous date/time appears correctly in preview and storage.
- Ambiguous date/time is never silently converted into a wrong deadline.
- Works in airplane mode on Windows and Android.
- Tests cover both languages, relative dates, ambiguity, invalid input, date boundaries, and Cairo timezone behavior.
- No AI, internet, or subject selection is required.

### 4.2 Resume Point — P0, v0.5.0

**Status:** Implemented and merged in PR #11 (`6c20d8be`). Each task stores one current editable stopping note. It can be updated from task details or Focus Room, appears in the Dashboard return-to-study card, and is included in backup/restore. Migration 003 adds the table; older v1 backups are restored with an empty Resume Point table.

Requirements:
- Each task can hold one current editable resume note, for example “وقفت عند ص 42 بعد شرح EPON”.
- Show the latest note when opening a task and as a compact “Pick up where you left off” card on return.
- Allow updates from Task details and the end-of-focus flow.
- Persist locally across app restarts and include it in backup/restore.
- Never silently overwrite a non-empty note.
- Do not show an empty or misleading prompt when no note exists.

Acceptance:
- Note survives restart, can be edited/cleared, and is visible on the relevant task.
- Dashboard highlights the most recently updated relevant task.
- Existing v1/v2 databases migrate safely.
- Old backups restore with an empty note; new backups round-trip the value.

### 4.3 Brain Dump — P0, v0.5.0

**Status:** Implemented and merged in PR #11 (`6c20d8be`). Focus Room captures a thought without pausing the timer. Open items appear on Dashboard and can be resolved or converted into tasks; conversion uses a stable task ID to prevent duplicates on retry.

Requirements:
- Add a small capture affordance inside Focus Room.
- Save a thought and return to the timer immediately.
- Store local content, created time, and open/resolved state.
- Allow converting an entry into a task while retaining its source record.
- Do not interrupt, pause, or stop the focus timer.
- Provide a small inbox outside the focus screen.

Acceptance:
- Saving a thought leaves the timer running.
- Entry survives restart and can be resolved or converted.
- Retrying conversion does not create duplicate tasks.
- Active focus screen remains minimal.

### 4.4 Distraction-free Focus Screen — P0, v0.5.0

**Status:** Implemented and merged in PR #12 (`c1566a55`). Minimal Focus hides the sidebar, top bar, mobile navigation, duration/mode selectors, ambience, and history panels. It retains the current task, shared timer, essential controls, Resume Point, and Brain Dump. Desktop users can exit with Esc; touch users have an on-screen exit button. The mode does not create a second timer or reset the active session.

Requirements:
- Offer a minimal presentation showing one task (or “unassigned focus”), timer, and essential controls only.
- Keep Pause/Resume, Finish, and Brain Dump reachable.
- Hide backlog, analytics, planner cards, and unrelated navigation.
- Provide a deliberate exit without losing the session.
- Support keyboard navigation on Windows, touch targets on Android, and reduced-motion preferences.

Acceptance:
- Entering/leaving the view never resets the timer or active task.
- Session remains valid when navigating away and returning.
- No unrelated data is visible in the minimal layout.
- Works at 920px desktop width and common Android phone sizes.

### 4.5 Native/background timer notifications — P0 follow-up, v0.6.0

Requirements:
- Preserve the existing in-app completion chime.
- Add alert enable/disable, volume, and test-sound settings.
- Add native completion notifications where supported.
- Request Android notification permission at an appropriate time with a clear explanation.
- Design background/closed-app timing separately from Web Audio. Do not promise guaranteed delivery until native scheduling and lifecycle tests prove it.
- If notification permission is denied or unsupported, keep the in-app timer functional and explain the limitation.

Acceptance:
- In-app chime can be enabled/disabled and volume is bounded.
- Native notification is shown in supported foreground/background scenarios.
- Permission denial does not break timer behavior.
- Windows notification settings being disabled do not crash the app.
- Manual tests cover foreground, minimized/background, screen lock, process restart, and permission denial.
- Documentation states exactly what is guaranteed and what is best-effort.

### 4.6 Flowtime — P1, v0.6.0

**Status:** Implemented on PR #14's feature branch; awaiting Windows/Android CI and merge. The timer is open-ended, persists verified elapsed time through pause/checkpoint/recovery, and offers a deterministic adjustable break suggestion after 15 minutes.

Requirements:
- Add Flowtime as a distinct mode; do not change Pomodoro/Deep Work behavior.
- Flowtime counts elapsed focus without a fixed countdown target.
- User ends the focus period manually.
- Suggest a break based on actual focused duration using a documented, testable rule.
- User can dismiss or adjust the suggestion.
- Persist elapsed time through checkpoints and lifecycle changes.
- Store mode as flowtime without inventing a target duration.

Acceptance:
- Flowtime does not stop at the old Pomodoro target.
- Pause/resume and recovery remain correct.
- Break suggestion is deterministic and tested.
- Existing historical sessions remain unchanged.

### 4.7 Energy-aware recommendations — P1, v0.6.0

**Status:** Merged in PR #15 (`9bf9ac4f`); Windows and Android CI passed.

Requirements:
- Let the user select daily energy: High, Medium, or Low.
- Rank tasks by remaining estimated effort, task priority, and deadline urgency using local, explainable rules.
- Keep critical tasks and deadlines within 48 hours ahead of energy-fit suggestions, including at Low energy.
- Preserve the full existing task-priority list; recommendations are additive and do not change tasks or calendar blocks.
- Explain why a task was suggested.
- Allow changing energy at any time.
- Never infer health or emotional conditions from usage data.

Acceptance:
- High/Medium/Low produce meaningfully different recommendations on test fixtures.
- Critical and near-deadline work remains visible.
- Ranking is deterministic, explainable, and offline.
- The daily selection is stored locally by device date; no database migration or cloud service is required.

### 4.8 Rescue Mode — P1, v0.6.0

**Status:** Merged in PR #16 (`999c99b3`); Windows and Android CI passed.

Requirements:
- Offer a small recovery action when the day is disrupted.
- Recommend one achievable action, normally 15–20 minutes, using priority, deadlines, remaining effort, daily energy, and the next free availability window.
- Allow a shorter action when only a shorter task or time window fits.
- Do not repack the entire backlog into the remaining day.
- Treat lectures and all existing planned blocks as busy time, preserving manual/locked blocks.
- Show a proposal; do not silently change the schedule.
- Describe it as a recovery step, not as completion of the whole day.

Acceptance:
- One primary action and at most one optional follow-up.
- No unrelated tasks are marked complete or silently moved.
- Dismissal leaves stored data unchanged; opening the proposal in Focus Room only prepares a paused timer.
- Test no available time, no open tasks, critical deadlines, short availability windows, low energy, and preservation of existing busy blocks.

### 4.9 One-click missed-task rescheduling — P1, v0.6.0

**Status:** Merged in PR #18 (`b5c5da6e`); Windows and Android CI passed.

Requirements:
- Provide “Replan missed work”.
- Reuse deterministic scheduling and availability/busy-block rules.
- Show before/after preview and a concise explanation.
- Never move manual/locked blocks without explicit user action.
- Respect daily capacity and exam cutoffs.
- Offer today-only and next-seven-days horizons.
- Use neutral language rather than punitive red overdue states.

Acceptance:
- Applying replan is atomic; discarding changes nothing.
- Locked/manual, completed, cancelled, and currently-running blocks are preserved.
- Only generated study blocks linked to replanned work (and their paired generated breaks) are replaced; unlinked or unrelated generated blocks stay in place and remain busy.
- Unscheduled work remains visible with its remaining effort.
- Today-only planning never creates a block in an elapsed time slot.
- Same inputs/date/timezone produce the same proposal.

### 4.10 Planned rest and exception days — P1, v0.6.0

**Status:** Implemented and merged in PR #19 (`54aeac2a`); Windows and Android CI passed on feature commit `ef7595d8` (108/108 Node tests on each platform, plus the Windows SQLite smoke test and both package builds).

Requirements:
- Allow marking a date Planned Rest or Exception Day.
- A Study day requires a completed Pomodoro, Deep Work, or Flowtime session with verified elapsed seconds.
- Planned Rest and Exception Day markers preserve an existing continuity streak but do not count as study days or add focus time/completed sessions.
- Keep “days studied” and “streak continuity” as separate metrics.
- An unmarked missed day breaks continuity; never auto-label a missed day as rest.
- A study record takes precedence over a marker on the same date.
- An unmarked current day is shown as Today open and does not prematurely break yesterday's streak; unmarked past dates are shown as Missed.
- Allow editing/removal, optional notes, and inspection of the dates included in a streak.
- Show recent activity and the upcoming seven days in the activity calendar; allow date-picker navigation to any date for editing/removal.
- Use device-local calendar dates and include markers in workspace backup/restore.

Acceptance:
- Streak logic is transparent and tested across study days, rest days, exception days, and unmarked missed days.
- Rest days never inflate focus time or completed session counts.
- User can inspect dates included in a streak.
- Old version-1 backups restore with an empty marker table; new backups preserve markers on round-trip.
- Rest-only/exception-only markers cannot create a streak without at least one verified study day.

### 4.11 Weekly Insights — P1, v0.6.0

- Show focus time, completed sessions, tasks completed, plan-vs-actual, and subject distribution.
- Distinguish missing data from zero activity.
- Offer one or two deterministic, actionable insights.
- Do not label correlation as causation or shame low-output weeks.
- Allow inspection of underlying sessions/tasks.

### 4.12 AI inside StudyFlow — P2, v0.7.0

Requirements:
- Provider-neutral adapter; UI does not depend on one vendor.
- AI disabled until explicitly configured.
- Explicit provider/model selection and user-owned credentials.
- Store secrets in platform secure storage, not SQLite, localStorage, source, or logs.
- Ask before sending study data externally; show a data preview and offer minimal-context mode.
- Treat model output as untrusted; validate structured results.
- Require confirmation before AI changes tasks, schedules, rest days, or focus settings.
- Core app works without AI, key, provider, or network.
- Show usage/cost information when available.

Acceptance:
- No API secret in frontend bundle, SQLite, backup, crash log, or Git history.
- Provider timeout/error cannot block offline features.
- AI cannot run raw SQL or arbitrary OS commands.
- Schedule suggestions pass the same local validation as human-generated plans.
- Tests cover malformed output, timeout, missing key, rate limits, and provider switching.

### 4.13 Muse Connector — P2, v0.7.0; access-dependent

Example requests:
- “What are my tasks today?”
- “Add an assignment due tomorrow at 7pm.”
- “Where did I stop in Networks?”
- “Suggest a plan for the next three days.”
- “Start a 50-minute focus session.”
- “Pause my focus timer.”
- “Show my weekly focus report.”

Requirements:
- Expose a narrow documented set of high-level REST/MCP tools; never expose arbitrary SQL.
- Separate read tools from write tools.
- Use account linking or strong device pairing; never embed a shared permanent secret in the app.
- Default to least privilege; read access is separable from write access.
- Record and authorize writes. Destructive actions require fresh approval and are excluded from the first release.
- Return truthful states: accepted, pending device, executed, denied, expired, or unavailable.
- Use idempotency keys and command expiry to prevent duplicate actions.
- Support rate limits, audit history, device revocation, and access revocation.
- If the device is offline or the app agent is not running, report unavailable.
- Make remote access opt-in and disclose what leaves the device.
- Preserve local-only mode.

Proposed first tool set:

Read:
- get_today_summary
- list_open_tasks
- get_task
- get_task_resume_point
- get_schedule
- get_exam_overview
- get_focus_status
- get_weekly_insights

Write:
- create_task
- update_task
- complete_task
- save_resume_point
- capture_brain_dump
- suggest_schedule (proposal only)
- apply_schedule (approved proposal only)
- start_focus
- pause_focus
- resume_focus
- finish_focus
- set_rest_day

Do not expose delete-all, backup restore, arbitrary settings mutation, arbitrary URL opening, file access, shell, or SQL in the first connector.

**Critical architecture constraint:** Muse runs outside the local device. It cannot safely read private SQLite or call localhost on the user's PC/phone. Remote control needs an authenticated relay or user-hosted gateway. The local app should maintain an outbound authenticated connection and execute validated commands. A relay may temporarily handle commands and selected response data; this must be disclosed.

**Muse dependency:** Meta's official connector platform describes developer preview/early access and selection in waves; public publishing must not be assumed. User-created custom connectors are a separate path and Meta says those are not reviewed by Meta. Muse and connector availability varies by market/account. Verify the user's actual account and connector flow before making this a release dependency.

Official references:
- [Meta AI Connectors](https://dev.meta.ai/products/connectors)
- [Muse Connector Guidelines](https://platform.muse.ai/docs)
- [How Muse works with Connectors](https://www.meta.com/en-gb/help/superintelligence/1687253048996149/)

Acceptance:
- User can connect/disconnect a test account and revoke a device.
- Read tools return only requested minimal data.
- Writes require the relevant permission/approval.
- Replayed commands cannot create duplicate tasks/sessions.
- Offline, expired, revoked, and unavailable states are correct.
- Tests use a non-production workspace.
- No account data reaches Muse without user connection and authorization.

### 4.14 Dashboard and polish — P2/P3, v0.8.0

- “Next best action” card explaining why it is suggested.
- Clear today progress and upcoming exam overview.
- Windows keyboard shortcuts.
- Responsive Android layouts and touch target review.
- Motion polish with reduced-motion support.
- Optional widgets only when they reduce steps.
- No element should compete with the current task or focus state.

## 5. Release plan

### v0.5.0 — Focus & Flow
Outcome: starting and returning to study takes less effort.

Scope: Quick Capture (PR #9), Resume Point and Brain Dump (PR #11), Minimal Focus (PR #12), and the in-app Focus/Break completion chime (PR #7). Native/background notifications and configurable alert preferences are deferred to v0.6.0.

Release gate: existing data/backups survive migration 003; Quick Capture, Resume Point, Brain Dump, and Minimal Focus work offline; in-app timer alerts are accurately documented; Windows and Android CI builds pass. Physical-device installation and full manual UI/lifecycle QA remain outstanding.

### v0.6.0 — Adaptive Study
Outcome: StudyFlow adapts to real energy and interruptions.

Scope: Flowtime, Energy Levels, Rescue Mode, missed-task rescheduling, Planned Rest/Exception Days, Weekly Insights.

Release gate: recommendation logic is deterministic/explainable; previews do not mutate data before approval; manual/locked events stay protected; streak rules are transparent and tested.

### v0.7.0 — Connected Intelligence
Outcome: optional AI inside StudyFlow and remote Muse control through a secure connector.

Scope: provider-neutral AI adapter, secure credential storage, user-controlled context sharing, REST/MCP prototype and authenticated relay, Muse custom-connector test and/or early-access application subject to access.

Release gate: security review, no secrets in frontend storage/repository, remote writes scoped/auditable/confirmed, revocation works, local-only mode remains usable, Muse availability/access confirmed.

### v0.8.0 — Daily Experience Polish
Outcome: coherent polished daily workflow on both devices.

Scope: Smart Dashboard, expanded insights, desktop shortcuts, Android ergonomics, onboarding/empty-state refinements, accessibility and reduced-motion review.

Release gate: manual visual QA in both themes, multiple desktop sizes, and Android phone layouts; navigation remains responsive.

## 6. Product-wide quality requirements

- Reliability: no silent loss of tasks, notes, sessions, or schedule edits.
- Performance: analytics and remote AI must not block basic navigation.
- Offline: task/focus/capture operations remain usable without network.
- Privacy: no academic data leaves device by default.
- Accessibility: keyboard navigation, focus indicators, screen-reader labels, contrast, reduced motion.
- Localization: timezone-safe storage and locale-aware rendering; Arabic parser handles common digits and expressions.
- Backup: every schema addition is included in versioned backup/restore.
- Cross-platform: core capability has a tested Tauri/Android behavior or a fallback adapter.
- Observability: useful safe errors; no secrets or unnecessary private study data in logs.

## 7. Definition of Done

1. Requirements and acceptance criteria are linked from the PR.
2. UI/data model is implemented with migrations where needed.
3. Unit tests cover rules and edge cases.
4. Backup/restore compatibility passes where data changes.
5. npm test and npm run build pass.
6. Windows and Android CI builds pass.
7. Relevant platform runtime is manually checked before describing it as fully verified.
8. README, changelog, and test report are updated.
9. Offline behavior, permissions, data sharing, and failure states are documented.
10. No secrets, personal data, or build artifacts are committed.

## 8. Explicit non-goals

- Mandatory accounts for core use.
- Mandatory cloud sync or AI.
- Arbitrary AI SQL/OS execution.
- Social feeds, leaderboards, or competitive streaks.
- Public Play Store release before persistent release signing and update behavior are ready.
- iOS delivery until macOS/Xcode CI and testing exist.
