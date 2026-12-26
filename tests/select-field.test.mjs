import test from "node:test";
import assert from "node:assert/strict";
import {
  SELECT_SEARCH_THRESHOLD, filterSelectOptions, nextSelectIndex,
  selectedSelectIndex, shouldShowSelectSearch,
} from "../src/engine/select-field.js";

const TASKS = [
  { value: "", label: "No task", sublabel: "Focus without a linked task" },
  { value: "t1", label: "Revise EPON types", sublabel: "Communication Technology" },
  { value: "t2", label: "Robotics kinematics drills", sublabel: "Robotics" },
  { value: "t3", label: "Image filters worksheet", sublabel: "Digital Image Processing" },
];

test("empty query returns every option in order, as a copy", () => {
  const result = filterSelectOptions(TASKS, "   ");
  assert.deepEqual(result, TASKS);
  assert.notEqual(result, TASKS);
});

test("filter matches labels case-insensitively", () => {
  assert.deepEqual(filterSelectOptions(TASKS, "ROBOTICS").map(o => o.value), ["t2"]);
  assert.deepEqual(filterSelectOptions(TASKS, "revise").map(o => o.value), ["t1"]);
});

test("filter matches sublabels (task subject) too", () => {
  assert.deepEqual(filterSelectOptions(TASKS, "communication").map(o => o.value), ["t1"]);
  assert.deepEqual(filterSelectOptions(TASKS, "linked").map(o => o.value), [""]);
});

test("every query word must match somewhere in label + sublabel", () => {
  assert.deepEqual(filterSelectOptions(TASKS, "image processing").map(o => o.value), ["t3"]);
  assert.deepEqual(filterSelectOptions(TASKS, "image robotics"), []);
  assert.deepEqual(filterSelectOptions(TASKS, "nope"), []);
});

test("options without a sublabel still filter by label", () => {
  const options = [{ value: "5", label: "5 minutes" }, { value: "10", label: "10 minutes" }];
  assert.deepEqual(filterSelectOptions(options, "10").map(o => o.value), ["10"]);
});

test("search box appears only for long lists", () => {
  assert.equal(shouldShowSelectSearch(SELECT_SEARCH_THRESHOLD - 1), false);
  assert.equal(shouldShowSelectSearch(SELECT_SEARCH_THRESHOLD), true);
  assert.equal(shouldShowSelectSearch(0), false);
});

test("arrow keys move and wrap; Home/End jump to the edges", () => {
  assert.equal(nextSelectIndex(4, 0, "ArrowDown"), 1);
  assert.equal(nextSelectIndex(4, 3, "ArrowDown"), 0);
  assert.equal(nextSelectIndex(4, 0, "ArrowUp"), 3);
  assert.equal(nextSelectIndex(4, 2, "ArrowUp"), 1);
  assert.equal(nextSelectIndex(4, 2, "Home"), 0);
  assert.equal(nextSelectIndex(4, 2, "End"), 3);
});

test("navigation from nothing active, empty lists, and other keys", () => {
  assert.equal(nextSelectIndex(4, -1, "ArrowDown"), 0);
  assert.equal(nextSelectIndex(4, -1, "ArrowUp"), 3);
  assert.equal(nextSelectIndex(0, -1, "ArrowDown"), -1);
  assert.equal(nextSelectIndex(4, 1, "Enter"), -1);
  assert.equal(nextSelectIndex(4, 1, "a"), -1);
});

test("selected index finds the value, including the empty no-task value", () => {
  assert.equal(selectedSelectIndex(TASKS, ""), 0);
  assert.equal(selectedSelectIndex(TASKS, "t2"), 2);
  assert.equal(selectedSelectIndex(TASKS, "missing"), -1);
  assert.equal(selectedSelectIndex([], ""), -1);
});
