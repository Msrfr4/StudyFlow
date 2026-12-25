import test from "node:test";
import assert from "node:assert/strict";
import { buildMissedWorkPlan } from "../src/engine/missed-replan.js";

const now = "2026-12-25T17:12:30";
const settings = {
  available_days: [0, 1, 2, 3, 4, 5, 6],
  availability_start: "16:00",
  availability_end: "20:00",
  preferred_session_minutes: 45,
  short_break_minutes: 10,
  daily_goal_minutes: 120,
};
const task = (id, extra = {}) => ({
  id, title: id, status: "not_started", priority: "high",
  estimate_minutes: 45, actual_minutes: 0, due_at: null, ...extra,
});
const block = (id, taskId, startsAt, endsAt, extra = {}) => ({
  id, title: id, block_type: "study", task_id: taskId,
  exam_topic_id: null, subject_id: null, starts_at: startsAt, ends_at: endsAt,
  status: "planned", locked: 0, source: "generated", ...extra,
});

test("today replan moves missed work into the remaining time, never into the past", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("missed", { estimate_minutes: 45 })],
    settings,
    existingBlocks: [block("old-missed", "missed", "2026-12-25T16:00:00", "2026-12-25T16:45:00")],
  });
  assert.equal(result.status, "ready");
  assert.equal(result.missedCount, 1);
  assert.equal(result.movedItems.length, 1);
  const start = new Date(result.movedItems[0].next[0].starts_at);
  assert.ok(start >= new Date(now));
  assert.equal(result.startDate, "2026-12-25");
  assert.equal(result.endDate, "2026-12-25");
  assert.equal(result.proposals.some(item => item.id === "old-missed"), false);
});

test("seven-day replan carries missed work into later available days", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "week",
    tasks: [task("missed-week", { estimate_minutes: 180 })],
    settings: { ...settings, daily_goal_minutes: 60 },
    existingBlocks: [block("old-week", "missed-week", "2026-12-24T17:00:00", "2026-12-24T17:45:00")],
  });
  const study = result.newProposals.filter(item => item.block_type === "study");
  assert.ok(study.length > 0);
  assert.ok(study.every(item => new Date(item.starts_at) >= new Date(now)));
  assert.ok(study.some(item => item.starts_at.slice(0, 10) > result.startDate));
});

test("future generated blocks for unrelated tasks are retained and reserved", () => {
  const retained = block("keep-task", "other-task", "2026-12-25T18:00:00", "2026-12-25T18:45:00");
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("missed-task") , task("other-task")],
    settings,
    existingBlocks: [
      block("old-missed", "missed-task", "2026-12-25T16:00:00", "2026-12-25T16:45:00"),
      retained,
    ],
  });
  assert.ok(result.retainedBlocks.some(item => item.id === "keep-task"));
  assert.ok(result.proposals.some(item => item.id === "keep-task"));
  const newStudy = result.newProposals.filter(item => item.block_type === "study");
  for (const item of newStudy) {
    const start = new Date(item.starts_at).getTime();
    const end = new Date(item.ends_at).getTime();
    assert.ok(end <= new Date(retained.starts_at).getTime() || start >= new Date(retained.ends_at).getTime());
  }
});

test("manual and locked blocks remain busy and are never included as replacements", () => {
  const manual = block("manual", "manual-task", "2026-12-25T17:30:00", "2026-12-25T18:30:00", { source: "manual" });
  const locked = block("locked", "locked-task", "2026-12-25T18:30:00", "2026-12-25T19:30:00", { locked: 1 });
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("missed")],
    settings,
    existingBlocks: [
      block("old", "missed", "2026-12-25T16:00:00", "2026-12-25T16:45:00"),
      manual, locked,
    ],
  });
  assert.ok(result.proposals.every(item => item.id !== "manual" && item.id !== "locked"));
  for (const item of result.newProposals.filter(block => block.block_type === "study")) {
    const start = new Date(item.starts_at).getTime();
    const end = new Date(item.ends_at).getTime();
    for (const fixed of [manual, locked]) {
      assert.ok(end <= new Date(fixed.starts_at).getTime() || start >= new Date(fixed.ends_at).getTime());
    }
  }
});

test("overdue tasks without an old generated block are included", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("overdue", { due_at: "2026-12-24T23:59:00" })],
    settings,
    existingBlocks: [],
  });
  assert.equal(result.missedCount, 1);
  assert.ok(result.movedItems.some(item => item.id === "overdue" && item.previous.length === 0));
});

test("exam topics past their exam cutoff are reported, never scheduled afterward", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "week",
    tasks: [],
    examTopics: [{
      id: "topic-old", title: "Old exam topic", exam_id: "exam-old",
      exam_title: "Old exam", exam_starts_at: "2026-12-25T16:00:00",
      estimate_minutes: 60, completed: 0,
    }],
    settings,
    existingBlocks: [block("future-expired-topic", null, "2026-12-25T18:00:00", "2026-12-25T18:45:00", { exam_topic_id: "topic-old" })],
  });
  assert.equal(result.newProposals.filter(item => item.exam_topic_id === "topic-old").length, 0);
  assert.equal(result.unscheduled[0].reason, "exam_passed");
});

test("same inputs and local date produce a deterministic preview", () => {
  const input = {
    now, horizon: "week",
    tasks: [task("stable", { estimate_minutes: 90 })],
    settings,
    existingBlocks: [block("old-stable", "stable", "2026-12-25T16:00:00", "2026-12-25T16:45:00")],
  };
  assert.deepEqual(buildMissedWorkPlan(input), buildMissedWorkPlan(input));
});

test("no missed items returns an empty preview without replacement proposals", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "week",
    tasks: [task("future", { due_at: "2026-12-30T23:59:00" })],
    settings,
    existingBlocks: [block("future-block", "future", "2026-12-26T16:00:00", "2026-12-26T16:45:00")],
  });
  assert.equal(result.status, "nothing_to_replan");
  assert.equal(result.proposals.length, 0);
});

test("missed work with no available study day remains visible as unscheduled", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("no-room")],
    settings: { ...settings, available_days: [1, 2, 3, 4] },
    existingBlocks: [block("old-no-room", "no-room", "2026-12-25T16:00:00", "2026-12-25T16:45:00")],
  });
  assert.equal(result.newProposals.filter(item => item.block_type === "study").length, 0);
  assert.ok(result.unscheduled.some(item => item.id === "no-room"));
});


test("completed generated sessions are history, not missed work", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("already-done")],
    settings,
    existingBlocks: [
      block("completed-session", "already-done", "2026-12-25T16:00:00", "2026-12-25T16:45:00", { status: "completed" }),
    ],
  });
  assert.equal(result.status, "nothing_to_replan");
});

test("future sessions for task-locked work are retained during another replan", () => {
  const lockedTask = task("keep-locked-task", { locked: 1 });
  const lockedFuture = block("keep-locked-future", "keep-locked-task", "2026-12-25T18:30:00", "2026-12-25T19:15:00");
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("missed-trigger"), lockedTask],
    settings,
    existingBlocks: [
      block("missed-trigger-old", "missed-trigger", "2026-12-25T16:00:00", "2026-12-25T16:45:00"),
      lockedFuture,
    ],
  });
  assert.ok(result.retainedBlocks.some(item => item.id === "keep-locked-future"));
  assert.ok(result.proposals.some(item => item.id === "keep-locked-future"));
});

test("tasks whose deadline passed earlier today can still be scheduled after now", () => {
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("same-day-overdue", { due_at: "2026-12-25T16:30:00", estimate_minutes: 45 })],
    settings,
    existingBlocks: [
      block("generated-2026-12-25-1-same-day-overdue", "same-day-overdue", "2026-12-25T15:00:00", "2026-12-25T15:30:00", { status: "completed" }),
      block("same-day-old-session", "same-day-overdue", "2026-12-25T16:00:00", "2026-12-25T16:45:00"),
    ],
  });
  const work = result.newProposals.filter(item => item.block_type === "study" && item.task_id === "same-day-overdue");
  assert.ok(work.length > 0);
  assert.ok(work.every(item => new Date(item.starts_at) >= new Date(now)));
  assert.notEqual(work[0].id, "generated-2026-12-25-1-same-day-overdue");
  assert.equal(result.movedItems[0].previous.length, 1);
});

test("completed generated blocks remain reserved when another task is replanned", () => {
  const completedFuture = block("completed-future", "other-task", "2026-12-25T17:13:00", "2026-12-25T18:00:00", { status: "completed" });
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("replanned-task")],
    settings,
    existingBlocks: [
      block("old-replanned", "replanned-task", "2026-12-25T16:00:00", "2026-12-25T16:45:00"),
      completedFuture,
    ],
  });
  const newStudy = result.newProposals.filter(item => item.block_type === "study" && item.task_id === "replanned-task");
  assert.ok(newStudy.length > 0);
  assert.ok(newStudy.every(item => new Date(item.starts_at) >= new Date(completedFuture.ends_at)));
});

test("an in-progress session for missed work stays fixed and reserved", () => {
  const activeSession = block("active-session", "active-task", "2026-12-25T17:00:00", "2026-12-25T17:45:00");
  const result = buildMissedWorkPlan({
    now, horizon: "today",
    tasks: [task("active-task")],
    settings,
    existingBlocks: [
      block("older-missed-session", "active-task", "2026-12-25T16:00:00", "2026-12-25T16:45:00"),
      activeSession,
    ],
  });
  assert.ok(result.retainedBlocks.some(item => item.id === "active-session"));
  assert.ok(result.proposals.some(item => item.id === "active-session"));
  const newStudy = result.newProposals.filter(item => item.block_type === "study" && item.task_id === "active-task");
  assert.ok(newStudy.length > 0);
  assert.ok(newStudy.every(item => new Date(item.starts_at) >= new Date(activeSession.ends_at)));
  assert.equal(result.movedItems[0].previous.length, 1);
});
