import test from "node:test";
import assert from "node:assert/strict";
import { generateStudyPlan, scoreTask } from "../src/engine/scheduler.js";

const day = "2026-12-24";
const tasks = [
  { id: "later", title: "Long reading", priority: "medium", status: "not_started", estimate_minutes: 60, actual_minutes: 0, due_at: "2027-01-10T12:00:00.000Z", subject_id: "s1" },
  { id: "urgent", title: "Submit assignment", priority: "high", category: "Assignment", status: "not_started", estimate_minutes: 45, actual_minutes: 0, due_at: "2026-12-25T12:00:00.000Z", subject_id: "s2" },
];

test("urgent deadlines materially increase task priority", () => {
  assert.ok(scoreTask(tasks[1], new Date(`${day}T08:00:00`)) > scoreTask(tasks[0], new Date(`${day}T08:00:00`)));
});

test("creates sessions only inside declared availability", () => {
  const result = generateStudyPlan({ date: day, tasks, availability: [{ start: "16:00", end: "19:00" }], sessionMinutes: 45, breakMinutes: 10, maxDailyMinutes: 180 });
  assert.ok(result.proposals.length > 0);
  for (const block of result.proposals) {
    const start = new Date(block.starts_at);
    const end = new Date(block.ends_at);
    assert.ok(start >= new Date(`${day}T16:00:00`));
    assert.ok(end <= new Date(`${day}T19:00:00`));
  }
});

test("does not overlap a fixed event", () => {
  const result = generateStudyPlan({ date: day, tasks, availability: [{ start: "16:00", end: "20:00" }], busyBlocks: [{ starts_at: `${day}T17:00:00`, ends_at: `${day}T18:00:00` }], sessionMinutes: 45, breakMinutes: 10, maxDailyMinutes: 180 });
  for (const block of result.proposals) {
    const start = new Date(block.starts_at).getTime();
    const end = new Date(block.ends_at).getTime();
    const busyStart = new Date(`${day}T17:00:00`).getTime();
    const busyEnd = new Date(`${day}T18:00:00`).getTime();
    assert.ok(end <= busyStart || start >= busyEnd);
  }
});

test("respects the daily study capacity", () => {
  const result = generateStudyPlan({ date: day, tasks: [{ id: "huge", title: "Huge task", status: "not_started", priority: "critical", estimate_minutes: 500, actual_minutes: 0 }], availability: [{ start: "08:00", end: "22:00" }], sessionMinutes: 50, breakMinutes: 10, maxDailyMinutes: 120 });
  assert.equal(result.plannedMinutes, 120);
  assert.equal(result.unscheduledMinutes, 380);
});

test("completed tasks are never scheduled", () => {
  const result = generateStudyPlan({ date: day, tasks: [{ id: "done", title: "Done", status: "completed", priority: "critical", estimate_minutes: 90 }], availability: [{ start: "08:00", end: "10:00" }] });
  assert.equal(result.proposals.length, 0);
});

test("unfinished exam topics are included in the generated plan and retain their relationship", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [],
    examTopics: [{ id: "topic-1", exam_id: "exam-1", exam_title: "Networks final", exam_starts_at: "2026-12-26T09:00:00.000Z", title: "Ethernet switching", subject_id: "s1", estimate_minutes: 45, difficulty: 4, importance: 5, completed: 0 }],
    availability: [{ start: "16:00", end: "18:00" }],
    sessionMinutes: 45,
    maxDailyMinutes: 90,
  });
  assert.equal(result.proposals.length, 1);
  assert.equal(result.proposals[0].exam_topic_id, "topic-1");
  assert.equal(result.proposals[0].task_id, null);
  assert.match(result.proposals[0].title, /Networks final: Ethernet switching/);
});

test("completed exam topics are excluded from scheduling", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [],
    examTopics: [{ id: "done-topic", exam_id: "exam-1", exam_title: "Networks final", exam_starts_at: "2026-12-26T09:00:00.000Z", title: "Completed chapter", estimate_minutes: 60, completed: 1 }],
    availability: [{ start: "16:00", end: "18:00" }],
  });
  assert.equal(result.proposals.length, 0);
});

test("an exam without chapters still contributes its preparation estimate", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [],
    examTopics: [{ id: "exam-prep-exam-2", exam_id: "exam-2", exam_title: "AI final", exam_starts_at: "2026-12-27T09:00:00.000Z", title: "General preparation", estimate_minutes: 90, difficulty: 4, importance: 4, completed: 0, virtual: true }],
    availability: [{ start: "16:00", end: "18:00" }],
    sessionMinutes: 45,
    maxDailyMinutes: 90,
  });
  assert.equal(result.plannedMinutes, 90);
  assert.ok(result.proposals.every(block => block.exam_topic_id === null));
  assert.ok(result.proposals.filter(block => block.block_type === "study").every(block => /AI final: General preparation/.test(block.title)));
});

test("same-day exam preparation is never scheduled after the exam starts", () => {
  const examTime = new Date(`${day}T17:00:00`).toISOString();
  const result = generateStudyPlan({
    date: day,
    tasks: [],
    examTopics: [{ id: "same-day-topic", exam_id: "same-day-exam", exam_title: "Evening exam", exam_starts_at: examTime, title: "Final review", estimate_minutes: 90, completed: 0 }],
    availability: [{ start: "16:00", end: "19:00" }],
    sessionMinutes: 45,
    maxDailyMinutes: 90,
  });
  const studyBlocks = result.proposals.filter(block => block.block_type === "study");
  assert.equal(result.plannedMinutes, 45);
  assert.equal(result.unscheduledMinutes, 45);
  for (const block of studyBlocks) assert.ok(new Date(block.ends_at) <= new Date(examTime));
});

test("overdue tasks remain schedulable instead of being discarded by their old deadline", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [{ id: "overdue", title: "Late assignment", status: "not_started", priority: "high", estimate_minutes: 30, due_at: "2026-12-20T23:59:00.000Z" }],
    availability: [{ start: "16:00", end: "18:00" }],
    sessionMinutes: 45,
    maxDailyMinutes: 60,
  });
  assert.equal(result.plannedMinutes, 30);
  assert.equal(result.proposals.filter(block => block.block_type === "study").length, 1);
});

test("weekly planning carries remaining task time forward and respects each daily limit", async () => {
  const { generateStudyWeek } = await import("../src/engine/scheduler.js");
  const result = generateStudyWeek({
    startDate: day,
    days: 2,
    tasks: [{ id: "weekly-task", title: "Prepare for exam", status: "not_started", priority: "high", estimate_minutes: 120, actual_minutes: 0, due_at: "2027-01-02T20:00:00.000Z" }],
    examTopics: [],
    settings: { available_days: [0,1,2,3,4,5,6], availability_start: "16:00", availability_end: "19:00", preferred_session_minutes: 45, short_break_minutes: 10, daily_goal_minutes: 60 },
    lectures: [],
    existingBlocks: [],
  });
  assert.equal(result.days, 2);
  assert.equal(result.plannedMinutes, 120);
  assert.equal(result.unscheduledMinutes, 0);
  assert.equal(result.dailySummaries.length, 2);
  assert.ok(result.dailySummaries.every(item => item.plannedMinutes <= 60));
  const study = result.proposals.filter(block => block.block_type === "study");
  assert.ok(study.some(block => block.starts_at.startsWith(day)));
  assert.ok(study.some(block => block.starts_at.startsWith("2026-12-25")));
  assert.equal(study.reduce((sum, block) => sum + (new Date(block.ends_at)-new Date(block.starts_at))/60000, 0), 120);
});

test("weekly planner excludes days outside availability and preserves manual busy periods", async () => {
  const { generateStudyWeek } = await import("../src/engine/scheduler.js");
  const result = generateStudyWeek({
    startDate: day,
    days: 3,
    tasks: [{ id: "blocked-task", title: "Reading", status: "not_started", priority: "critical", estimate_minutes: 90, actual_minutes: 0 }],
    examTopics: [],
    settings: { available_days: [5], availability_start: "16:00", availability_end: "19:00", preferred_session_minutes: 45, short_break_minutes: 10, daily_goal_minutes: 90 },
    lectures: [],
    existingBlocks: [{ id: "manual", title: "Appointment", starts_at: "2026-12-25T16:00:00", ends_at: "2026-12-25T19:00:00", source: "manual", locked: 0 }],
  });
  assert.equal(result.dailySummaries[0].plannedMinutes, 0);
  assert.equal(result.dailySummaries[1].plannedMinutes, 0);
  assert.ok(result.proposals.every(block => !block.starts_at.startsWith("2026-12-25")));
});

// --- Audit regressions (part A) ---

const weekSettings = { available_days: [0,1,2,3,4,5,6], availability_start: "16:00", availability_end: "22:00", preferred_session_minutes: 45, short_break_minutes: 10, daily_goal_minutes: 180 };

test("weekly planner schedules a virtual general-preparation topic once, not once per day", async () => {
  const { generateStudyWeek } = await import("../src/engine/scheduler.js");
  const result = generateStudyWeek({
    startDate: day, days: 7, tasks: [],
    examTopics: [{ id: "exam-prep-exam-9", exam_id: "exam-9", exam_title: "AI final", exam_starts_at: "2027-01-05T09:00:00.000Z", title: "General preparation", estimate_minutes: 300, difficulty: 4, importance: 4, completed: 0, virtual: true }],
    settings: weekSettings, lectures: [], existingBlocks: [],
  });
  assert.equal(result.plannedMinutes, 300);
  assert.equal(result.unscheduledMinutes, 0);
  assert.equal(result.endDate, "2026-12-30"); // inclusive last day
  const study = result.proposals.filter(block => block.block_type === "study");
  assert.ok(study.every(block => block.exam_topic_id === null && block.virtual_exam_topic_id === "exam-prep-exam-9"));
});

test("a task due earlier today remains schedulable late, like one due yesterday", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [{ id: "due-9am", title: "Due this morning", status: "not_started", priority: "high", estimate_minutes: 45, due_at: new Date(`${day}T09:00:00`).toISOString() }],
    availability: [{ start: "16:00", end: "19:00" }],
  });
  assert.equal(result.plannedMinutes, 45);
  assert.equal(result.unscheduledMinutes, 0);
});

test("preparation for an exam on an earlier day is never scheduled or reported unscheduled", async () => {
  const pastTopic = { id: "past-topic", exam_id: "past-exam", exam_title: "Old final", exam_starts_at: "2026-12-20T09:00:00.000Z", title: "Chapter", estimate_minutes: 60, completed: 0 };
  const single = generateStudyPlan({ date: day, tasks: [], examTopics: [pastTopic], availability: [{ start: "16:00", end: "19:00" }] });
  assert.equal(single.plannedMinutes, 0);
  const { generateStudyWeek } = await import("../src/engine/scheduler.js");
  const week = generateStudyWeek({
    startDate: day, days: 7,
    tasks: [{ id: "done", title: "Done", status: "completed", estimate_minutes: 90, actual_minutes: 0 }],
    examTopics: [pastTopic], settings: weekSettings, lectures: [], existingBlocks: [],
  });
  assert.equal(week.plannedMinutes, 0);
  assert.equal(week.unscheduledMinutes, 0);
  assert.deepEqual(week.remainingTasks, []);
});

test("a task starting on a later day is not scheduled before its start", async () => {
  const future = { id: "future-start", title: "Starts Friday", status: "not_started", estimate_minutes: 45, start_at: new Date("2026-12-26T09:00:00").toISOString() };
  const single = generateStudyPlan({ date: day, tasks: [future], availability: [{ start: "16:00", end: "19:00" }] });
  assert.equal(single.plannedMinutes, 0);
  const { generateStudyWeek } = await import("../src/engine/scheduler.js");
  const week = generateStudyWeek({ startDate: day, days: 7, tasks: [future], examTopics: [], settings: weekSettings, lectures: [], existingBlocks: [] });
  assert.equal(week.plannedMinutes, 45);
  const study = week.proposals.filter(block => block.block_type === "study");
  assert.ok(study.every(block => block.starts_at >= new Date("2026-12-26T00:00:00").toISOString()));
});

test("corrupt session/break lengths never produce overlapping or backwards blocks", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [{ id: "huge", title: "Huge", status: "not_started", priority: "critical", estimate_minutes: 500 }],
    availability: [{ start: "16:00", end: "22:00" }],
    sessionMinutes: 45, breakMinutes: -30, maxDailyMinutes: 500,
  });
  let previousEnd = 0;
  for (const block of result.proposals) {
    const start = new Date(block.starts_at).getTime();
    const end = new Date(block.ends_at).getTime();
    assert.ok(end > start, `${block.block_type} must end after it starts`);
    assert.ok(start >= previousEnd, "blocks must not overlap");
    previousEnd = end;
  }
});

test("planning for today never proposes a time that has already passed", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [{ id: "today-task", title: "Today", status: "not_started", estimate_minutes: 45 }],
    availability: [{ start: "16:00", end: "22:00" }],
    now: new Date(`${day}T18:30:20`),
  });
  assert.ok(result.proposals.length > 0);
  for (const block of result.proposals) {
    assert.ok(new Date(block.starts_at) >= new Date(`${day}T18:31:00`));
  }
});

test("a tiny remainder that fits before today's deadline still schedules", () => {
  const result = generateStudyPlan({
    date: day,
    tasks: [{ id: "tiny", title: "Tiny remainder", status: "not_started", estimate_minutes: 10, due_at: new Date(`${day}T16:15:00`).toISOString() }],
    availability: [{ start: "16:00", end: "19:00" }],
  });
  assert.equal(result.plannedMinutes, 10);
});

test("lecture times stored with seconds still block the planner", async () => {
  const { buildAvailability } = await import("../src/engine/scheduler.js");
  // 2026-12-24 is a Thursday (weekday 4).
  const { busyBlocks } = buildAvailability(day, { available_days: [4], availability_start: "16:00", availability_end: "22:00" },
    [{ weekday: 4, start_time: "17:00:00", end_time: "18:00:00" }], []);
  assert.deepEqual(busyBlocks, [{ starts_at: `${day}T17:00:00`, ends_at: `${day}T18:00:00` }]);
});
