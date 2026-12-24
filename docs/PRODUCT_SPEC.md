# StudyFlow product specification — 0.1

## Product promise

Help a student decide what to study next, reserve realistic time for it, focus on it, and learn from recorded progress.

## Primary user flows

1. Add subjects and their weekly lectures.
2. Create tasks with priority, deadline, and estimated duration.
3. Configure available days and study hours.
4. Add exam chapters/topics, preparation estimates, difficulty, and importance.
5. Generate a daily schedule proposal from unfinished tasks and exam topics.
6. Review and apply the proposed study blocks.
7. Start a focus session linked to a task.
8. Finish the session and update recorded time.
9. Review task, subject, habit, and focus summaries.
10. Export or restore a local backup.

## Core product requirements in 0.1

- English-only UI; Unicode text is supported in stored content.
- Local SQLite persistence.
- No account or remote service required for core use.
- Daily scheduling runs locally and deterministically.
- Existing fixed activities are passed to the scheduler as unavailable time.
- Daily capacity is a hard limit.
- Completed and cancelled tasks are excluded from scheduling.
- Tasks support nested steps/subtasks with independent completion tracking.
- Task priority, due-date urgency, exam proximity, and exam-topic difficulty/importance affect scheduling order.
- Scheduled exam-topic blocks are linked to their source exam topic in SQLite.
- Generated plans are previewed before being applied.
- Focus history separates planned target from elapsed focus time.
- Focus state is checkpointed periodically; long unverified restart gaps are not automatically counted as focused time.
- Same-day exam preparation blocks must end no later than the exam start time.
- Overdue tasks remain schedulable as recovery work.
- Analytics distinguish focus modes from breaks.
- Backups are versioned JSON snapshots.

## Non-goals for the first development slice

- AI-generated scheduling decisions.
- Social productivity features.
- Cloud account synchronization.
- Payment/subscription functionality.
- Mobile application.

## Acceptance principle

A feature is not complete merely because it has a visible screen. It must persist valid data, handle empty states, and have its critical behavior tested.
