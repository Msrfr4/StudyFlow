// Focus Room task ordering: today's incomplete tasks first, in the
// order the user created them, then the rest by creation order.

function dayKey(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const p = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function addDays(key, days) {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + days);
  return dayKey(d);
}

export function isOpenTask(task) {
  return task && !["completed", "cancelled"].includes(task.status);
}

function byCreation(a, b) {
  const ca = String(a.created_at || ""), cb = String(b.created_at || "");
  if (ca !== cb) return ca < cb ? -1 : 1;
  return String(a.id).localeCompare(String(b.id));
}

/** Bucket label for grouping in the picker. */
export function focusTaskBucket(task, today) {
  const due = dayKey(task?.due_at);
  if (!due) return "No due date";
  if (due <= today) return "Today's tasks";
  if (due <= addDays(today, 7)) return "This week";
  return "Later";
}

const BUCKET_ORDER = ["Today's tasks", "This week", "Later", "No due date"];

/** Open tasks grouped Today / This week / Later / No due date,
 *  each group in creation order. Empty groups omitted. */
export function groupFocusTasks(tasks, today, blocks) {
  const groups = BUCKET_ORDER.map(label => ({ label, tasks: [] }));
  const plannedIds = plannedFocusTaskIds(blocks, today);
  const sorted = (tasks || []).filter(isOpenTask).sort(byCreation);
  const ordered = [...plannedIds.map(id => sorted.find(t => t.id === id)).filter(Boolean),
    ...sorted.filter(t => !plannedIds.includes(t.id))];
  for (const task of ordered) {
    if (plannedIds.includes(task.id)) { groups[0].tasks.push(task); continue; }
    groups[BUCKET_ORDER.indexOf(focusTaskBucket(task, today))].tasks.push(task);
  }
  return groups.filter(g => g.tasks.length);
}

/** Task ids from today's generated plan, in planned-block
 *  chronological order (first occurrence wins). */
export function plannedFocusTaskIds(blocks, today) {
  const ids = [];
  const todays = (blocks || [])
    .filter(b => b && b.task_id && dayKey(b.starts_at) === today && b.status !== "completed" && b.status !== "cancelled")
    .sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
  for (const b of todays) if (!ids.includes(b.task_id)) ids.push(b.task_id);
  return ids;
}

/** Flat suggestion order: generated-plan tasks first (block order),
 *  then today's tasks in creation order, then the rest. */
export function orderedFocusTasks(tasks, today, blocks) {
  const open = (tasks || []).filter(isOpenTask).sort(byCreation);
  const planned = plannedFocusTaskIds(blocks, today)
    .map(id => open.find(t => t.id === id)).filter(Boolean);
  const rest = open.filter(t => !planned.includes(t));
  const todays = rest.filter(t => focusTaskBucket(t, today) === "Today's tasks");
  return [...planned, ...todays, ...rest.filter(t => !todays.includes(t))];
}

/** First task to auto-select, or "" when there are none. */
export function autoFocusTaskId(tasks, today, blocks) {
  return orderedFocusTasks(tasks, today, blocks)[0]?.id || "";
}

/** After finishing a session on `finishedId`, advance to the next
 *  task in suggestion order (wrapping); a lone task stays selected. */
export function nextFocusTaskId(tasks, today, finishedId, blocks) {
  const ordered = orderedFocusTasks(tasks, today, blocks);
  if (!ordered.length) return "";
  const i = ordered.findIndex(t => t.id === finishedId);
  if (i < 0) return ordered[0].id;
  return ordered[(i + 1) % ordered.length].id;
}
