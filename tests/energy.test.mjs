import test from "node:test";
import assert from "node:assert/strict";
import { recommendEnergyTasks } from "../src/engine/energy.js";

const now = new Date("2026-12-25T10:00:00.000Z");
const makeTask = (id, estimate_minutes, extra = {}) => ({
  id,
  title: id,
  priority: "medium",
  status: "not_started",
  estimate_minutes,
  actual_minutes: 0,
  due_at: "2027-02-01T10:00:00.000Z",
  ...extra,
});
const choices = [
  makeTask("short", 15),
  makeTask("medium", 45),
  makeTask("long", 120),
];

test("High, Medium, and Low energy produce meaningfully different rankings", () => {
  assert.equal(recommendEnergyTasks({ tasks: choices, energyLevel: "high", now, limit: 1 })[0].task.id, "long");
  assert.equal(recommendEnergyTasks({ tasks: choices, energyLevel: "medium", now, limit: 1 })[0].task.id, "medium");
  assert.equal(recommendEnergyTasks({ tasks: choices, energyLevel: "low", now, limit: 1 })[0].task.id, "short");
});

test("critical work stays ahead of a low-energy quick win", () => {
  const tasks = [
    makeTask("quick-win", 10, { priority: "low" }),
    makeTask("critical-project", 180, { priority: "critical" }),
  ];
  const result = recommendEnergyTasks({ tasks, energyLevel: "low", now, limit: 1 });
  assert.equal(result[0].task.id, "critical-project");
  assert.equal(result[0].isUrgent, true);
});

test("near-deadline work is protected at every energy level", () => {
  const tasks = [
    makeTask("easy-later", 10, { priority: "low" }),
    makeTask("due-tomorrow", 120, { priority: "medium", due_at: "2026-12-26T09:00:00.000Z" }),
  ];
  const result = recommendEnergyTasks({ tasks, energyLevel: "low", now, limit: 1 });
  assert.equal(result[0].task.id, "due-tomorrow");
  assert.match(result[0].reason, /Due within 24 hours/);
});

test("all urgent tasks remain in the suggestions even when they exceed the normal limit", () => {
  const tasks = [
    makeTask("critical-a", 30, { priority: "critical" }),
    makeTask("critical-b", 60, { priority: "critical" }),
    makeTask("critical-c", 90, { priority: "critical" }),
    makeTask("ordinary", 15, { priority: "low" }),
  ];
  const result = recommendEnergyTasks({ tasks, energyLevel: "low", now, limit: 1 });
  assert.deepEqual(result.map(item => item.task.id).sort(), ["critical-a", "critical-b", "critical-c"]);
});

test("completed, cancelled, and fully estimated tasks are not suggested", () => {
  const tasks = [
    makeTask("done", 30, { status: "completed" }),
    makeTask("cancelled", 30, { status: "cancelled" }),
    makeTask("finished-estimate", 30, { actual_minutes: 30 }),
  ];
  assert.deepEqual(recommendEnergyTasks({ tasks, now }), []);
});

test("recommendations explain their fit and reflect remaining effort", () => {
  const result = recommendEnergyTasks({ tasks: [makeTask("partly-done", 45, { actual_minutes: 15 })], energyLevel: "medium", now });
  assert.equal(result[0].remainingMinutes, 30);
  assert.match(result[0].reason, /moderate task/i);
  assert.equal(result[0].fitLabel, "Balanced fit");
});

test("ranking is deterministic for identical inputs", () => {
  const first = recommendEnergyTasks({ tasks: choices, energyLevel: "medium", now }).map(item => item.task.id);
  const second = recommendEnergyTasks({ tasks: choices, energyLevel: "medium", now }).map(item => item.task.id);
  assert.deepEqual(first, second);
});

test("invalid energy levels and task collections are rejected", () => {
  assert.throws(() => recommendEnergyTasks({ tasks: [], energyLevel: "exhausted", now }), /Energy level/);
  assert.throws(() => recommendEnergyTasks({ tasks: null, now }), /array of tasks/);
});

test("tasks that have not started yet are not recommended", () => {
  const tasks = [makeTask("future", 45, { start_at: "2027-01-10T10:00:00.000Z" })];
  assert.deepEqual(recommendEnergyTasks({ tasks, energyLevel: "medium", now }), []);
});
