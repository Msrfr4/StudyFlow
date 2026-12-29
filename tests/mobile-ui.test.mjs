import test from "node:test";
import assert from "node:assert/strict";
import {
  MOBILE_PRIMARY_IDS,
  MOBILE_LABELS,
  isMobilePrimary,
  moreDestinationIds,
  filterTasksByRange,
  groupTasksForMobile,
  pickUpNext,
  plannerDateStrip,
  plannerBlockKind,
} from "../src/engine/mobile-ui.js";

const TODAY = "2026-12-26";
const task = (over) => ({
  id: Math.random().toString(36).slice(2),
  title: "t",
  status: "not_started",
  priority: "medium",
  due_at: null,
  ...over,
});

test("bottom nav: Home/Planner/Tasks/Focus/Translator primary, rest in More", () => {
  assert.deepEqual(MOBILE_PRIMARY_IDS, ["dashboard", "planner", "tasks", "focus", "translator"]);
  assert.equal(MOBILE_LABELS.dashboard, "Home");
  assert.equal(MOBILE_LABELS.translator, "Translator");
  assert.ok(isMobilePrimary("translator"));
  assert.ok(!isMobilePrimary("statistics"));
  const all = ["dashboard", "planner", "calendar", "tasks", "subjects", "exams", "focus", "translator", "statistics"];
  assert.deepEqual(moreDestinationIds(all), ["calendar", "subjects", "exams", "statistics"]);
});

test("task range filters: today includes overdue, upcoming includes undated", () => {
  const tasks = [
    task({ id: "overdue", due_at: "2026-12-24T09:00:00" }),
    task({ id: "today", due_at: "2026-12-26T18:00:00" }),
    task({ id: "later", due_at: "2026-12-28T09:00:00" }),
    task({ id: "undated" }),
    task({ id: "done", status: "completed", due_at: "2026-12-26T09:00:00" }),
    task({ id: "cancelled", status: "cancelled", due_at: "2026-12-26T09:00:00" }),
  ];
  assert.deepEqual(filterTasksByRange(tasks, "today", TODAY).map((t) => t.id), ["overdue", "today"]);
  assert.deepEqual(filterTasksByRange(tasks, "upcoming", TODAY).map((t) => t.id), ["later", "undated"]);
  assert.equal(filterTasksByRange(tasks, "all", TODAY).length, 6);
});

test("task grouping drops empty groups and cancelled work", () => {
  const groups = groupTasksForMobile(
    [
      task({ id: "a", due_at: "2026-12-20T09:00:00" }),
      task({ id: "b", due_at: "2026-12-26T09:00:00" }),
      task({ id: "c" }),
      task({ id: "d", status: "completed" }),
      task({ id: "e", status: "cancelled" }),
    ],
    TODAY,
  );
  assert.deepEqual(groups.map((g) => g.name), ["Overdue", "Today", "No date", "Completed"]);
});

test("up next prefers the next unfinished study block, then urgent task", () => {
  const blocks = [
    { id: "past", block_type: "study", status: "planned", starts_at: "2026-12-26T08:00:00", ends_at: "2026-12-26T09:00:00", task_id: null },
    { id: "next", block_type: "study", status: "planned", starts_at: "2026-12-26T11:00:00", ends_at: "2026-12-26T12:00:00", task_id: "t1" },
    { id: "brk", block_type: "break", status: "planned", starts_at: "2026-12-26T10:30:00", ends_at: "2026-12-26T10:45:00", task_id: null },
  ];
  const tasks = [task({ id: "t1", title: "Networks" })];
  const pick = pickUpNext(blocks, tasks, "2026-12-26T10:00:00");
  assert.equal(pick.kind, "block");
  assert.equal(pick.block.id, "next");
  assert.equal(pick.task.title, "Networks");

  const fallback = pickUpNext([], [
    task({ id: "low", priority: "low", due_at: "2026-12-26T09:00:00" }),
    task({ id: "high-late", priority: "high", due_at: "2026-12-30T09:00:00" }),
    task({ id: "high-soon", priority: "high", due_at: "2026-12-27T09:00:00" }),
  ], "2026-12-26T10:00:00");
  assert.equal(fallback.kind, "task");
  assert.equal(fallback.task.id, "high-soon");
  assert.equal(pickUpNext([], [], "2026-12-26T10:00:00"), null);
});

test("planner date strip centres the selected day across month ends", () => {
  const strip = plannerDateStrip("2026-12-31");
  assert.equal(strip.length, 7);
  assert.equal(strip[3], "2026-12-31");
  assert.equal(strip[0], "2026-12-28");
  assert.equal(strip[6], "2027-01-03");
});

test("planner block kinds distinguish meaning", () => {
  assert.equal(plannerBlockKind({ block_type: "break" }), "break");
  assert.equal(plannerBlockKind({ block_type: "lecture" }), "lecture");
  assert.equal(plannerBlockKind({ block_type: "study", exam_topic_id: "x" }), "exam");
  assert.equal(plannerBlockKind({ block_type: "study", locked: 1 }), "locked");
  assert.equal(plannerBlockKind({ block_type: "study", source: "generated" }), "proposed");
  assert.equal(plannerBlockKind({ block_type: "study" }, { proposed: true }), "proposed");
  assert.equal(plannerBlockKind({ block_type: "study", locked: 0, source: "manual" }), "study");
});
