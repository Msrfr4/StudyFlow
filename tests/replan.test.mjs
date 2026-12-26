import test from "node:test";
import assert from "node:assert/strict";
import { buildMissedWorkReplan } from "../src/engine/replan.js";

const day = "2026-12-25";
const settings = {
  theme: "dark",
  daily_goal_minutes: 90,
  preferred_session_minutes: 45,
  short_break_minutes: 10,
  long_break_minutes: 20,
  available_days: [0, 1, 2, 3, 4, 5, 6],
  availability_start: "16:00",
  availability_end: "19:00",
};
function localTime(date, hours, minutes = 0) {
  const value = new Date(date + "T00:00:00");
  value.setHours(hours, minutes, 0, 0);
  return value;
}
function task(overrides = {}) {
  return {
    id: "task-1",
    title: "Review networking",
    status: "not_started",
    priority: "high",
    estimate_minutes: 60,
    actual_minutes: 0,
    due_at: day + "T12:00:00",
    subject_id: null,
    ...overrides,
  };
}
function block(overrides = {}) {
  return {
    id: "block-1",
    title: "Review networking",
    block_type: "study",
    task_id: "task-1",
    exam_topic_id: null,
    subject_id: null,
    starts_at: day + "T16:00:00",
    ends_at: day + "T16:45:00",
    status: "planned",
    locked: 0,
    source: "generated",
    ...overrides,
  };
}

test("finds overdue unfinished tasks and proposes a recovery plan", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 1,
    tasks: [task()],
    settings,
  });
  assert.equal(result.status, "ready");
  assert.equal(result.missedWork.length, 1);
  assert.equal(result.proposals.filter(item => item.block_type === "study").length, 2);
  assert.equal(result.days, 1);
});

test("detects a missed unfinished planned session even when the task has no deadline", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 7,
    tasks: [task({ due_at: null })],
    settings,
    existingBlocks: [block({ starts_at: day + "T13:00:00", ends_at: day + "T13:45:00" })],
  });
  assert.equal(result.missedWork.length, 1);
  assert.match(result.missedWork[0].reason, /session was missed/);
});

test("completed or cancelled past sessions do not count as missed work", () => {
  for (const status of ["completed", "cancelled"]) {
    const result = buildMissedWorkReplan({
      now: localTime(day, 15),
      tasks: [task({ due_at: null })],
      settings,
      existingBlocks: [block({ status, starts_at: day + "T13:00:00", ends_at: day + "T13:45:00" })],
    });
    assert.equal(result.status, "nothing_to_replan");
  }
});

test("future generated work is included so applying a replan does not drop it", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 7,
    tasks: [task(), task({ id: "future", title: "Future scheduled task", due_at: "2027-01-20T12:00:00" })],
    settings,
    existingBlocks: [block({ id: "future-block", task_id: "future", title: "Future scheduled task", starts_at: "2026-12-26T16:00:00", ends_at: "2026-12-26T16:45:00" })],
  });
  assert.ok(result.proposals.some(item => item.task_id === "future"));
  assert.ok(result.replaceBlockIds.includes("future-block"));
});

test("a future generated block is explicitly compared instead of silently dropped", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 7,
    tasks: [task(), task({ id: "future", title: "Future scheduled task", due_at: "2027-01-20T12:00:00" })],
    settings,
    existingBlocks: [block({ id: "future-block", task_id: "future", title: "Future scheduled task", starts_at: "2026-12-26T16:00:00", ends_at: "2026-12-26T16:45:00" })],
  });
  const change = result.changes.find(item => item.id === "future-block");
  assert.ok(change);
  assert.ok(["retained", "moved", "not_placed"].includes(change.status));
  if (change.status === "retained" || change.status === "moved") {
    assert.ok(change.toStart);
    assert.ok(change.toEnd);
  }
  assert.ok(result.replaceBlockIds.includes("future-block"));
});

test("manual and locked blocks remain unavailable to the replan scheduler", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 1,
    tasks: [task()],
    settings: { ...settings, availability_end: "18:00" },
    existingBlocks: [
      block({ id: "manual", source: "manual", starts_at: day + "T16:00:00", ends_at: day + "T17:00:00" }),
      block({ id: "locked", source: "generated", locked: 1, starts_at: day + "T17:00:00", ends_at: day + "T18:00:00" }),
    ],
  });
  assert.equal(result.proposals.filter(item => item.block_type === "study").length, 0);
  assert.equal(result.unscheduledWork.length, 1);
});

test("today-only replanning never schedules before the current time", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 18, 30),
    horizonDays: 1,
    tasks: [task()],
    settings,
  });
  for (const item of result.proposals) assert.ok(new Date(item.starts_at) >= localTime(day, 18, 30));
  assert.equal(result.plannedMinutes, 30);
  assert.equal(result.unscheduledWork[0].remainingMinutes, 30);
});

test("if today's remaining capacity is too short, work remains unscheduled rather than time-travelling", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 18, 50),
    horizonDays: 1,
    tasks: [task()],
    settings,
  });
  assert.equal(result.proposals.length, 0);
  assert.equal(result.unscheduledWork.length, 1);
});

test("unlinked generated study blocks are preserved and remain busy", () => {
  const orphan = block({
    id: "unlinked-generated",
    task_id: null,
    exam_topic_id: null,
    title: "Unassigned focus",
    starts_at: day + "T16:00:00",
    ends_at: day + "T17:00:00",
  });
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 1,
    tasks: [task()],
    settings,
    existingBlocks: [orphan],
  });
  assert.ok(!result.replaceBlockIds.includes(orphan.id));
  assert.ok(!result.changes.some(item => item.id === orphan.id));
  assert.ok(result.proposals.filter(item => item.block_type === "study").every(item => {
    const start = new Date(item.starts_at).getTime();
    const end = new Date(item.ends_at).getTime();
    return end <= new Date(orphan.starts_at).getTime() || start >= new Date(orphan.ends_at).getTime();
  }));
});

test("only generated breaks paired with replanned sessions are replaced", () => {
  const session = block({
    id: "linked-session",
    starts_at: day + "T16:00:00",
    ends_at: day + "T16:45:00",
  });
  const pairedBreak = block({
    id: "linked-break",
    title: "Take a short break",
    block_type: "break",
    task_id: null,
    starts_at: day + "T16:45:00",
    ends_at: day + "T16:55:00",
  });
  const unrelatedBreak = block({
    id: "unrelated-break",
    title: "Take a short break",
    block_type: "break",
    task_id: null,
    starts_at: day + "T18:00:00",
    ends_at: day + "T18:10:00",
  });
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 1,
    tasks: [task()],
    settings,
    existingBlocks: [session, pairedBreak, unrelatedBreak],
  });
  assert.ok(result.replaceBlockIds.includes("linked-session"));
  assert.ok(result.replaceBlockIds.includes("linked-break"));
  assert.ok(!result.replaceBlockIds.includes("unrelated-break"));
});

test("a currently running generated block stays busy and is not offered as a move", () => {
  const now = localTime(day, 16, 15);
  const running = block({
    id: "running-block",
    starts_at: day + "T16:00:00",
    ends_at: day + "T17:00:00",
  });
  const result = buildMissedWorkReplan({
    now,
    horizonDays: 1,
    tasks: [task()],
    settings,
    existingBlocks: [running],
  });
  assert.ok(result.proposals.filter(item => item.block_type === "study").length > 0);
  assert.ok(result.proposals.every(item => {
    const start = new Date(item.starts_at).getTime();
    const end = new Date(item.ends_at).getTime();
    return end <= new Date(running.starts_at).getTime() || start >= new Date(running.ends_at).getTime();
  }));
  assert.ok(!result.changes.some(item => item.id === running.id));
  assert.ok(!result.replaceBlockIds.includes(running.id));
});

test("exam topics are not replanned after the exam starts", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 7,
    tasks: [task({ due_at: null })],
    examTopics: [{
      id: "topic-past",
      title: "Past exam topic",
      exam_id: "exam-1",
      exam_title: "Past exam",
      exam_starts_at: day + "T09:00:00",
      estimate_minutes: 45,
      completed: 0,
    }],
    settings,
    existingBlocks: [block({ id: "topic-block", task_id: null, exam_topic_id: "topic-past", starts_at: day + "T13:00:00", ends_at: day + "T13:45:00" })],
  });
  assert.ok(!result.proposals.some(item => item.exam_topic_id === "topic-past"));
  assert.ok(!result.unscheduledWork.some(item => item.id === "topic-past"));
  assert.ok(!result.replaceBlockIds.includes("topic-block"));
});

test("same input and local date/timezone produce a deterministic preview", () => {
  const input = {
    now: localTime(day, 15),
    horizonDays: 7,
    tasks: [task()],
    settings,
  };
  assert.deepEqual(buildMissedWorkReplan(input), buildMissedWorkReplan(input));
});

test("cancelled generated sessions do not block the recovery schedule or get replaced", () => {
  const cancelled = block({
    id: "cancelled-generated",
    status: "cancelled",
    starts_at: day + "T16:00:00",
    ends_at: day + "T17:00:00",
  });
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 1,
    tasks: [task()],
    settings,
    existingBlocks: [cancelled],
  });
  assert.ok(!result.replaceBlockIds.includes(cancelled.id));
  assert.ok(result.proposals.some(item =>
    item.block_type === "study" && new Date(item.starts_at).getTime() === new Date(cancelled.starts_at).getTime()
  ));
});

test("replan proposal IDs cannot overwrite preserved completed generated blocks", () => {
  const completed = block({
    id: "generated-" + day + "-1-task-1",
    status: "completed",
    starts_at: day + "T13:00:00",
    ends_at: day + "T13:45:00",
  });
  const result = buildMissedWorkReplan({
    now: localTime(day, 15),
    horizonDays: 1,
    tasks: [task()],
    settings,
    existingBlocks: [completed],
  });
  assert.equal(result.status, "ready");
  assert.ok(result.proposals.length > 0);
  assert.notEqual(result.proposals[0].id, completed.id);
  assert.ok(!result.replaceBlockIds.includes(completed.id));
  assert.match(result.proposals[0].id, /^replan-/);
});

test("no task or plan data produces a calm empty state", () => {
  const result = buildMissedWorkReplan({ now: localTime(day, 15), tasks: [], settings });
  assert.equal(result.status, "nothing_to_replan");
  assert.equal(result.proposals.length, 0);
  assert.deepEqual(result.replaceBlockIds, []);
});

test("a missed virtual general-preparation block is replanned, not ignored", () => {
  const result = buildMissedWorkReplan({
    now: localTime(day, 18),
    horizonDays: 7,
    tasks: [],
    examTopics: [{
      id: "exam-prep-exam-1", exam_id: "exam-1", exam_title: "AI final",
      exam_starts_at: "2026-12-28T09:00:00.000Z", title: "General preparation",
      estimate_minutes: 90, difficulty: 4, importance: 4, completed: 0,
      virtual: true, subject_id: "s1",
    }],
    settings: { ...settings, availability_end: "22:00", daily_goal_minutes: 180 },
    existingBlocks: [block({
      id: "virtual-block", title: "AI final: General preparation",
      task_id: null, exam_topic_id: null, subject_id: "s1",
      starts_at: day + "T16:00:00", ends_at: day + "T16:45:00",
    })],
  });
  assert.equal(result.status, "ready");
  assert.equal(result.missedWork.length, 1);
  assert.equal(result.missedWork[0].id, "exam-prep-exam-1");
  assert.ok(result.replaceBlockIds.includes("virtual-block"));
  const study = result.proposals.filter(item => item.block_type === "study");
  assert.equal(study.reduce((sum, item) => sum + (new Date(item.ends_at) - new Date(item.starts_at)) / 60000, 0), 90);
  assert.ok(study.every(item => item.exam_topic_id === null && item.virtual_exam_topic_id === "exam-prep-exam-1"));
});
