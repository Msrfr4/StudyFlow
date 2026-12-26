import test from "node:test";
import assert from "node:assert/strict";
import { recommendRescueAction } from "../src/engine/rescue.js";

const now = new Date("2026-12-25T18:00:00.000");
const localIso = (hours, minutes) => {
  const value = new Date(now);
  value.setHours(hours, minutes, 0, 0);
  return value.toISOString();
};
const availability = [{ start: "16:00", end: "22:00" }];
const task = (id, extra = {}) => ({
  id,
  title: id,
  priority: "medium",
  status: "not_started",
  estimate_minutes: 60,
  actual_minutes: 0,
  due_at: "2027-01-10T12:00:00.000",
  ...extra,
});

test("proposes one achievable action of 15 to 20 minutes in today's available time", () => {
  const result = recommendRescueAction({ tasks: [task("chapter")], now, availability });
  assert.equal(result.status, "ready");
  assert.equal(result.action.durationMinutes, 20);
  assert.equal(result.action.task.id, "chapter");
  assert.equal(result.action.startsAt, now.toISOString());
  assert.equal(new Date(result.action.endsAt).getTime() - new Date(result.action.startsAt).getTime(), 20 * 60_000);
});

test("no available time returns a clear empty result", () => {
  const result = recommendRescueAction({
    tasks: [task("chapter")],
    now,
    availability,
    busyBlocks: [{ starts_at: localIso(16, 0), ends_at: localIso(22, 0) }],
  });
  assert.equal(result.status, "no_time");
  assert.equal(result.action, null);
});

test("no unfinished tasks returns no_tasks", () => {
  const result = recommendRescueAction({ tasks: [task("done", { status: "completed" })], now, availability });
  assert.equal(result.status, "no_tasks");
  assert.equal(result.action, null);
});

test("critical work remains the primary rescue action even when a low-energy quick win exists", () => {
  const result = recommendRescueAction({
    tasks: [
      task("easy", { priority: "low", estimate_minutes: 15 }),
      task("critical", { priority: "critical", estimate_minutes: 180 }),
    ],
    now,
    availability,
    energyLevel: "low",
  });
  assert.equal(result.action.task.id, "critical");
  assert.equal(result.action.isUrgent, true);
  assert.equal(result.action.durationMinutes, 15);
  assert.match(result.action.reason, /Critical priority/);
});

test("near deadlines take precedence over an easier later task", () => {
  const result = recommendRescueAction({
    tasks: [
      task("easy-later", { priority: "low", estimate_minutes: 10 }),
      task("due-tomorrow", { priority: "medium", estimate_minutes: 120, due_at: "2026-12-26T09:00:00" }),
    ],
    now,
    availability,
    energyLevel: "low",
  });
  assert.equal(result.action.task.id, "due-tomorrow");
  assert.match(result.action.reason, /Due within 24 hours/);
});

test("uses a short remaining free window without exceeding it", () => {
  const result = recommendRescueAction({
    tasks: [task("chapter")],
    now,
    availability,
    busyBlocks: [{ starts_at: localIso(18, 12), ends_at: localIso(22, 0) }],
  });
  assert.equal(result.status, "ready");
  assert.equal(result.action.durationMinutes, 12);
  assert.equal(result.action.endsAt, localIso(18, 12));
});

test("preserves manual and locked blocks by treating every supplied block as busy", () => {
  const result = recommendRescueAction({
    tasks: [task("chapter")],
    now,
    availability,
    busyBlocks: [{ starts_at: localIso(18, 0), ends_at: localIso(18, 40) }],
  });
  assert.equal(result.action.startsAt, localIso(18, 40));
});

test("low energy offers a shorter step and explains the choice", () => {
  const result = recommendRescueAction({ tasks: [task("chapter")], now, availability, energyLevel: "low" });
  assert.equal(result.action.durationMinutes, 15);
  assert.equal(result.action.fitLabel, "Small first step");
  assert.match(result.action.reason, /first 15 minutes/);
});

test("short tasks can use a shorter action when appropriate", () => {
  const result = recommendRescueAction({
    tasks: [task("finish", { estimate_minutes: 8 })],
    now,
    availability,
  });
  assert.equal(result.action.durationMinutes, 8);
});

test("discarding a recommendation cannot mutate tasks or busy blocks", () => {
  const tasks = [task("chapter")];
  const busyBlocks = [{ starts_at: localIso(19, 0), ends_at: localIso(19, 30) }];
  const beforeTasks = structuredClone(tasks);
  const beforeBusy = structuredClone(busyBlocks);
  recommendRescueAction({ tasks, now, availability, busyBlocks });
  assert.deepEqual(tasks, beforeTasks);
  assert.deepEqual(busyBlocks, beforeBusy);
});

test("same inputs produce the same recommendation", () => {
  const input = { tasks: [task("chapter")], now, availability };
  assert.deepEqual(recommendRescueAction(input), recommendRescueAction(input));
});

test("invalid input is rejected", () => {
  assert.throws(() => recommendRescueAction({ tasks: null }), /array of tasks/);
  assert.throws(() => recommendRescueAction({ tasks: [], energyLevel: "exhausted" }), /Energy level/);
});

test("falls back to a smaller task when the highest-ranked task cannot fit", () => {
  const result = recommendRescueAction({
    tasks: [
      task("critical-long", { priority: "critical", estimate_minutes: 180 }),
      task("small-step", { priority: "low", estimate_minutes: 8 }),
    ],
    now,
    availability: [{ start: "18:00", end: "18:08" }],
  });
  assert.equal(result.status, "ready");
  assert.equal(result.action.task.id, "small-step");
  assert.equal(result.action.durationMinutes, 8);
});

test("rescue never proposes a task that has not started yet", () => {
  const result = recommendRescueAction({
    tasks: [task("future", { start_at: "2027-01-10T10:00:00.000" })],
    now, availability,
  });
  assert.equal(result.status, "no_tasks");
});
