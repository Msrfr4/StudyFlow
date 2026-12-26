const priorityWeight = { critical: 120, high: 70, medium: 40, low: 15 };
const HOUR = 60 * 60 * 1000;

function at(date, clock) {
  const [hours, minutes] = String(clock).split(":").map(Number);
  const value = new Date(date + "T00:00:00");
  value.setHours(hours, minutes, 0, 0);
  return value;
}

function localDateKey(value) {
  return value.getFullYear() + "-" +
    String(value.getMonth() + 1).padStart(2, "0") + "-" +
    String(value.getDate()).padStart(2, "0");
}

function validRange(start, end) {
  return Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) && end > start;
}

function minutesBetween(start, end) {
  return Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000));
}

function freeWindows(date, availability, busyBlocks, now) {
  const slots = availability
    .map(slot => ({ start: at(date, slot.start), end: at(date, slot.end) }))
    .filter(slot => validRange(slot.start, slot.end))
    .map(slot => ({ start: new Date(Math.max(slot.start.getTime(), now.getTime())), end: slot.end }))
    .filter(slot => validRange(slot.start, slot.end));

  const busy = busyBlocks
    .map(block => ({ start: new Date(block.starts_at), end: new Date(block.ends_at) }))
    .filter(block => validRange(block.start, block.end))
    .sort((a, b) => a.start - b.start);

  let free = slots;
  for (const block of busy) {
    const next = [];
    for (const slot of free) {
      if (block.end <= slot.start || block.start >= slot.end) {
        next.push(slot);
        continue;
      }
      if (block.start > slot.start) next.push({ start: slot.start, end: block.start });
      if (block.end < slot.end) next.push({ start: block.end, end: slot.end });
    }
    free = next;
  }
  return free
    .filter(slot => minutesBetween(slot.start, slot.end) >= 1)
    .sort((a, b) => a.start - b.start);
}

function deadlineDetails(task, nowMs) {
  if (!task.due_at) return { score: 0, urgent: false, reason: "" };
  const due = new Date(task.due_at).getTime();
  if (!Number.isFinite(due)) return { score: 0, urgent: false, reason: "" };
  const delta = due - nowMs;
  if (delta <= 0) return { score: 100, urgent: true, reason: "This task is overdue" };
  if (delta <= 24 * HOUR) return { score: 110, urgent: true, reason: "Due within 24 hours" };
  if (delta <= 48 * HOUR) return { score: 90, urgent: true, reason: "Due within 48 hours" };
  if (delta <= 72 * HOUR) return { score: 55, urgent: false, reason: "Due within 3 days" };
  if (delta <= 7 * 24 * HOUR) return { score: 30, urgent: false, reason: "Due this week" };
  return { score: 0, urgent: false, reason: "" };
}

function energyFit(level, remaining) {
  if (level === "low") {
    if (remaining <= 30) return { score: 35, label: "Gentle next step", reason: "A short first step is a manageable place to restart" };
    return { score: 10, label: "Small first step", reason: "You only need to tackle the first 15 minutes" };
  }
  if (level === "high") {
    if (remaining >= 60) return { score: 24, label: "Build momentum", reason: "A focused block can move a substantial task forward" };
    return { score: 10, label: "Quick progress", reason: "A short block can close a useful piece of work" };
  }
  if (remaining <= 45) return { score: 20, label: "Balanced next step", reason: "A compact action is a good way to regain momentum" };
  return { score: 12, label: "Steady progress", reason: "A short, focused block is enough to restart this task" };
}

/**
 * Proposes one small recovery action without changing tasks or calendar blocks.
 * Callers must pass the real local availability and all existing busy blocks.
 */
export function recommendRescueAction({
  tasks,
  now = new Date(),
  availability = [],
  busyBlocks = [],
  energyLevel = "medium",
  maxMinutes = 20,
} = {}) {
  if (!Array.isArray(tasks)) throw new Error("An array of tasks is required.");
  if (!Array.isArray(availability) || !Array.isArray(busyBlocks)) throw new Error("Availability and busy blocks must be arrays.");
  if (!["high", "medium", "low"].includes(energyLevel)) throw new Error("Energy level must be high, medium, or low.");

  const current = now instanceof Date ? new Date(now) : new Date(now);
  if (!Number.isFinite(current.getTime())) throw new Error("A valid current date is required.");
  const date = localDateKey(current);
  const openTasks = tasks.filter(task =>
    task && !["completed", "cancelled"].includes(task.status) &&
    (!task.start_at || !Number.isFinite(new Date(task.start_at).getTime()) || new Date(task.start_at).getTime() <= current.getTime()) &&
    Math.max(0, Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0)) > 0
  );

  if (!openTasks.length) {
    return { status: "no_tasks", action: null, availableMinutes: 0, message: "There are no unfinished tasks to recover today." };
  }

  const windows = freeWindows(date, availability, busyBlocks, current);
  const capacityMinutes = windows.reduce((best, slot) => Math.max(best, minutesBetween(slot.start, slot.end)), 0);
  const preferredMinutes = Math.max(1, Math.min(20, Math.floor(Number(maxMinutes) || 20), energyLevel === "low" ? 15 : 20));
  const earliestWindow = windows.find(slot => minutesBetween(slot.start, slot.end) >= 1);

  if (!earliestWindow) {
    return { status: "no_time", action: null, availableMinutes: 0, message: "There is no free time left inside today's availability window." };
  }

  const ranked = openTasks.map(task => {
    const remainingMinutes = Math.max(0, Math.ceil(Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0)));
    const deadline = deadlineDetails(task, current.getTime());
    const fit = energyFit(energyLevel, remainingMinutes);
    const priority = priorityWeight[task.priority] ?? priorityWeight.medium;
    return {
      task,
      remainingMinutes,
      isUrgent: task.priority === "critical" || deadline.urgent,
      score: priority + deadline.score + fit.score,
      deadlineReason: task.priority === "critical" ? "Critical priority" : deadline.reason,
      fitLabel: fit.label,
      fitReason: fit.reason,
      dueTimestamp: task.due_at ? new Date(task.due_at).getTime() : Number.POSITIVE_INFINITY,
    };
  }).sort((a, b) =>
    Number(b.isUrgent) - Number(a.isUrgent) ||
    b.score - a.score ||
    a.dueTimestamp - b.dueTimestamp ||
    String(a.task.title || "").localeCompare(String(b.task.title || ""))
  );

  let chosenWindow = null;
  let durationMinutes = 0;
  let selected = null;
  for (const candidateTask of ranked) {
    for (const slot of windows) {
      const available = minutesBetween(slot.start, slot.end);
      const candidateMinutes = Math.min(preferredMinutes, available, candidateTask.remainingMinutes);
      const viableMinimum = Math.min(10, candidateTask.remainingMinutes);
      if (candidateMinutes >= viableMinimum) {
        selected = candidateTask;
        chosenWindow = slot;
        durationMinutes = candidateMinutes;
        break;
      }
    }
    if (selected) break;
  }

  if (!chosenWindow || !selected) {
    return { status: "no_time", action: null, availableMinutes: capacityMinutes, message: "The remaining free windows are too short for a useful recovery step." };
  }
  const reasons = [selected.deadlineReason, selected.fitReason].filter(Boolean);
  const endsAt = new Date(chosenWindow.start.getTime() + durationMinutes * 60000);
  return {
    status: "ready",
    availableMinutes: minutesBetween(chosenWindow.start, chosenWindow.end),
    message: "A small recovery step is available. Your existing schedule will stay unchanged.",
    action: {
      task: selected.task,
      durationMinutes,
      remainingMinutes: selected.remainingMinutes,
      isUrgent: selected.isUrgent,
      fitLabel: selected.fitLabel,
      reason: reasons.join(" • "),
      startsAt: chosenWindow.start.toISOString(),
      endsAt: endsAt.toISOString(),
    },
  };
}
