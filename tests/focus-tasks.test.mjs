import test from "node:test";
import assert from "node:assert/strict";
import { autoFocusTaskId, groupFocusTasks, nextFocusTaskId, orderedFocusTasks } from "../src/engine/focus-tasks.js";

const today = "2026-12-30";
const t = (id, created, due, status = "not_started") => ({ id, title: id, created_at: created, due_at: due, status });
const tasks = [
  t("later", "2026-12-01T09:00:00", "2027-01-20T23:59:00"),
  t("today-b", "2026-12-29T10:00:00", "2026-12-30T23:59:00"),
  t("today-a", "2026-12-28T10:00:00", "2026-12-30T23:59:00"),
  t("overdue", "2026-12-27T10:00:00", "2026-12-29T23:59:00"),
  t("week", "2026-12-26T10:00:00", "2027-01-03T23:59:00"),
  t("nodate", "2026-12-25T10:00:00", null),
  t("done", "2026-12-24T10:00:00", "2026-12-30T23:59:00", "completed"),
];

test("today first in creation order, then rest by creation", () => {
  assert.deepEqual(orderedFocusTasks(tasks, today).map(x => x.id),
    ["overdue", "today-a", "today-b", "later", "nodate", "week"]);
  assert.equal(autoFocusTaskId(tasks, today), "overdue");
});

test("no today tasks falls back to creation order", () => {
  assert.equal(autoFocusTaskId([tasks[0], tasks[4]], today), "later");
  assert.equal(autoFocusTaskId([], today), "");
});

test("groups for See all tasks", () => {
  assert.deepEqual(groupFocusTasks(tasks, today).map(g => [g.label, g.tasks.map(x => x.id)]), [
    ["Today's tasks", ["overdue", "today-a", "today-b"]],
    ["This week", ["week"]],
    ["Later", ["later"]],
    ["No due date", ["nodate"]],
  ]);
});

test("advance after completion wraps, lone task stays", () => {
  assert.equal(nextFocusTaskId(tasks, today, "today-a"), "today-b");
  assert.equal(nextFocusTaskId(tasks, today, "week"), "overdue");
  assert.equal(nextFocusTaskId([tasks[1]], today, "today-b"), "today-b");
});

test("generated plan order beats creation order", () => {
  const blocks = [
    { task_id: "today-b", starts_at: "2026-12-30T10:00:00", status: "planned" },
    { task_id: "week", starts_at: "2026-12-30T09:00:00", status: "planned" },
    { task_id: "today-b", starts_at: "2026-12-30T11:00:00", status: "planned" },
    { task_id: "later", starts_at: "2026-12-31T09:00:00", status: "planned" },
  ];
  assert.equal(autoFocusTaskId(tasks, today, blocks), "week");
  assert.deepEqual(orderedFocusTasks(tasks, today, blocks).map(x => x.id).slice(0, 4),
    ["week", "today-b", "overdue", "today-a"]);
  assert.equal(nextFocusTaskId(tasks, today, "week", blocks), "today-b");
  assert.deepEqual(groupFocusTasks(tasks, today, blocks)[0].tasks.map(x => x.id),
    ["week", "today-b", "overdue", "today-a"]);
});
