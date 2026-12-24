# Product research notes

## Research scope

StudyFlow takes product cues from established task, student-planning, focus, and learning tools. The aim is to combine a narrow set of complementary workflows rather than reproduce a competitor's full feature list.

## Product patterns adopted

| Reference product | Useful pattern | StudyFlow interpretation |
|---|---|---|
| TickTick | Quick tasks, calendar, focus timer, habits, compact daily overview | Task-first dashboard, task-linked focus, clear daily planning |
| MyStudyLife | Subjects, lectures, assignments, exams, academic schedule | Academic entities and timetable are first-class data |
| Focus To-Do | Pomodoro attached to specific tasks and time history | Focus sessions can be associated with tasks and subjects |
| Forest | Visual reinforcement for focused work | Restrained progress and milestones; no punishment loop |
| Study Bunny | Low-friction study logging and gentle motivation | Habits and progress cues without clutter |
| Todoist | Fast task capture, priority and due-date organization | Lightweight task entry and sorting |
| Anki | Spaced review and active recall | Candidate future module, not included in the first working slice |
| Motion / Reclaim | Time-aware auto scheduling | Deterministic local scheduler, with explainable constraints and user approval |

## Product decisions

1. Daily planning is the center of the experience.
2. Academic structure (subjects, lectures, exams) must feed the planner.
3. Actual focus time must be distinct from planned duration.
4. Exam topics join the same scheduling queue as tasks, with separate persistent relationships.
5. Rescheduling should be a proposal, not a silent rewrite.
6. Core functionality must not depend on AI or an internet connection.
7. Avoid social feeds, leaderboards, punitive streak mechanics, and excessive gamification.

## Technical references

- Tauri Windows installer and Linux cross-compilation documentation: https://v2.tauri.app/distribute/windows-installer/
- Tauri Windows prerequisites: https://v2.tauri.app/start/prerequisites/
- Tauri SQL plugin and migration documentation: https://v2.tauri.app/plugin/sql/
- Tauri capabilities and permissions: https://v2.tauri.app/security/capabilities/

The official SQL plugin documentation describes SQLite support and migration registration. The plugin's default permission set enables reads and connection open/close; writes require `sql:allow-execute`, which is included in the app capability.

## Scope deliberately deferred

- AI study assistant and provider keys
- Google Calendar OAuth sync
- Spaced-repetition flashcards
- System tray and global hotkeys
- Native notification scheduling
- Multi-week rotating timetables and complex semester rules
- Rich recurring-task workflows, full editing for every academic record, a dedicated weekly auto-planning workflow, and automatic multi-day exam revision distribution

These are follow-on features. They should be implemented only after the first Windows build is compiled and validated.
