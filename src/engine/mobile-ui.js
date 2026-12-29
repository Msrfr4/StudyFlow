// Pure helpers for the mobile (<=720px) experience: bottom-nav
// destinations, task filtering/grouping, the Dashboard "Up Next"
// pick, and the Planner date strip / block classification.
// No DOM, no storage — unit-tested in tests/mobile-ui.test.mjs.

/** Primary bottom-nav destinations, in bar order. Translator is
 *  primary; Calendar/Exams/Statistics/Subjects/Profile/Settings/App
 *  tour live in the More sheet. */
export const MOBILE_PRIMARY_IDS = ["dashboard", "focus", "translator", "planner", "tasks"];
export const MOBILE_LABELS = {
  dashboard: "Home",
  planner: "Planner",
  tasks: "Tasks",
  focus: "Focus",
  translator: "Translator",
};

export function isMobilePrimary(id) {
  return MOBILE_PRIMARY_IDS.includes(id);
}

/** NAV ids that belong in the More sheet, preserving NAV order. */
export function moreDestinationIds(allIds) {
  return allIds.filter((id) => !isMobilePrimary(id));
}

const OPEN = (t) => t.status !== "completed" && t.status !== "cancelled";
const dueKey = (t) => (t.due_at ? String(t.due_at).slice(0, 10) : null);

/**
 * Task range filter for the mobile Tasks page.
 * today: open work due today or overdue (what needs attention now).
 * upcoming: open work due after today, plus undated open work.
 * all: everything passed in (including completed).
 */
export function filterTasksByRange(tasks, range, todayKey) {
  if (range === "today") {
    return tasks.filter((t) => OPEN(t) && dueKey(t) !== null && dueKey(t) <= todayKey);
  }
  if (range === "upcoming") {
    return tasks.filter((t) => OPEN(t) && (dueKey(t) === null || dueKey(t) > todayKey));
  }
  return [...tasks];
}

/** Group tasks for the mobile list; empty groups are dropped. */
export function groupTasksForMobile(tasks, todayKey) {
  const groups = [
    { name: "Overdue", items: [] },
    { name: "Today", items: [] },
    { name: "Upcoming", items: [] },
    { name: "No date", items: [] },
    { name: "Completed", items: [] },
  ];
  for (const t of tasks) {
    if (t.status === "completed") groups[4].items.push(t);
    else if (!OPEN(t)) continue;
    else if (dueKey(t) === null) groups[3].items.push(t);
    else if (dueKey(t) < todayKey) groups[0].items.push(t);
    else if (dueKey(t) === todayKey) groups[1].items.push(t);
    else groups[2].items.push(t);
  }
  return groups.filter((g) => g.items.length > 0);
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };

/**
 * Dashboard "Up Next": the next study block that has not ended yet
 * (today first), otherwise the most urgent open task (priority, then
 * earliest due date, undated last). Returns {kind, block?, task?}|null.
 */
export function pickUpNext(blocks, tasks, nowISO) {
  const now = new Date(nowISO).getTime();
  const upcoming = (blocks || [])
    .filter((b) => b.block_type === "study" && b.status !== "completed" && b.status !== "cancelled")
    .filter((b) => new Date(b.ends_at).getTime() > now)
    .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  if (upcoming.length) {
    const block = upcoming[0];
    const task = block.task_id ? (tasks || []).find((t) => t.id === block.task_id) || null : null;
    return { kind: "block", block, task };
  }
  const open = (tasks || []).filter(OPEN).sort((a, b) => {
    const rank = (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
    if (rank) return rank;
    const da = dueKey(a) || "9999-12-31";
    const db = dueKey(b) || "9999-12-31";
    return da.localeCompare(db);
  });
  return open.length ? { kind: "task", task: open[0] } : null;
}

/** Seven local date keys centred on `centerKey` (selected day in middle). */
export function plannerDateStrip(centerKey, count = 7) {
  const center = new Date(`${centerKey}T12:00:00`);
  const half = Math.floor(count / 2);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(center);
    d.setDate(center.getDate() + i - half);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
}

/**
 * Visual kind for a planner timeline block so colour carries meaning:
 * break / lecture / exam / locked / proposed / study / personal.
 */
export function plannerBlockKind(block, { proposed = false } = {}) {
  if (!block) return "study";
  if (block.block_type === "break") return "break";
  if (block.block_type === "lecture") return "lecture";
  if (block.block_type === "personal") return "personal";
  if (block.exam_topic_id || block.virtual_exam_topic_id) return "exam";
  if (proposed || block.source === "generated") return "proposed";
  if (block.locked) return "locked";
  return "study";
}

export const PLANNER_KIND_LABELS = {
  study: "Study",
  break: "Break",
  lecture: "Lecture",
  exam: "Exam prep",
  locked: "Locked",
  proposed: "Proposed",
  personal: "Personal",
};
