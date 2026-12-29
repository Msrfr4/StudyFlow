import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeDisplayName, firstName, isRtlName, greetingLine, dashboardBannerLine,
  goalLine, emptyTasksLine, plannerLine, planReadyLine, focusLine,
  sessionCompleteNotification,
} from "../src/engine/personalization.js";

test("name normalization trims, collapses, caps, rejects non-strings", () => {
  assert.equal(normalizeDisplayName("  Mohamed   Ahmed "), "Mohamed Ahmed");
  assert.equal(normalizeDisplayName(""), "");
  assert.equal(normalizeDisplayName(null), "");
  assert.equal(normalizeDisplayName(42), "");
  assert.equal([...normalizeDisplayName("x".repeat(200))].length, 60);
  assert.equal(normalizeDisplayName("a\nb\tc"), "a b c");
});

test("first name and RTL detection, Arabic names supported", () => {
  assert.equal(firstName("Mohamed Ahmed"), "Mohamed");
  assert.equal(firstName("محمد المجتبى"), "محمد");
  assert.equal(firstName(""), "");
  assert.equal(isRtlName("محمد"), true);
  assert.equal(isRtlName("Mohamed"), false);
});

test("greeting addresses by name, neutral without", () => {
  assert.match(greetingLine("Mohamed", 9, "2026-12-29"), /^Good morning, Mohamed\. /);
  assert.match(greetingLine("محمد", 20, "2026-12-29"), /^Good evening, محمد\. /);
  assert.match(greetingLine("", 14, "2026-12-29"), /^Good afternoon\. /);
  assert.ok(!greetingLine("", 9, "x").includes(","));
});

test("messages vary by seed but are stable for same seed", () => {
  const a = greetingLine("Mohamed", 9, "2026-12-29");
  assert.equal(a, greetingLine("Mohamed", 9, "2026-12-29"));
  const variants = new Set(["2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"].map((d) => greetingLine("Mohamed", 9, d)));
  assert.ok(variants.size > 1);
});

test("dashboard, goal, empty, planner lines use name or fallback", () => {
  assert.match(dashboardBannerLine("Mohamed", "d"), /Mohamed/);
  assert.ok(!dashboardBannerLine("", "d").includes("Mohamed"));
  assert.match(goalLine("Mohamed", true, "d"), /Mohamed/);
  assert.match(goalLine("", true, "d"), /Nice work/);
  assert.match(emptyTasksLine("Sara"), /Sara/);
  assert.match(plannerLine("Sara"), /^Sara,/);
  assert.match(planReadyLine("Sara", "week"), /Plan ready, Sara/);
  assert.match(planReadyLine("", "day"), /^Plan ready —/);
});

test("focus lines cover states with and without name", () => {
  for (const state of ["idle", "running", "paused", "complete"]) {
    assert.match(focusLine("Mohamed", state, "d"), /Mohamed/);
    assert.ok(focusLine("", state, "d").length > 0);
  }
  assert.match(sessionCompleteNotification("Mohamed", 25), /Mohamed.*25 min/);
  assert.match(sessionCompleteNotification("", 25), /25 min/);
});
