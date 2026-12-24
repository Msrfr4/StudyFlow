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
