const priorityWeight = { critical: 120, high: 70, medium: 40, low: 15 };
const HOUR = 60 * 60 * 1000;

function getDeadline(task, now) {
  if (!task.due_at) return { score: 0, urgent: false, delta: null, reason: "" };
  const due = new Date(task.due_at).getTime();
  if (!Number.isFinite(due)) return { score: 0, urgent: false, delta: null, reason: "" };
  const delta = due - now;
  if (delta <= 0) return { score: 90, urgent: true, delta, reason: "Overdue" };
  if (delta <= 24 * HOUR) return { score: 100, urgent: true, delta, reason: "Due within 24 hours" };
  if (delta <= 48 * HOUR) return { score: 78, urgent: true, delta, reason: "Due within 48 hours" };
  if (delta <= 72 * HOUR) return { score: 55, urgent: false, delta, reason: "Due within 3 days" };
  if (delta <= 7 * 24 * HOUR) return { score: 30, urgent: false, delta, reason: "Due this week" };
  if (delta <= 14 * 24 * HOUR) return { score: 12, urgent: false, delta, reason: "Upcoming deadline" };
  return { score: 0, urgent: false, delta, reason: "" };
}

function remainingFor(task) {
  return Math.max(0, Math.ceil(Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0)));
}

function energyFit(level, minutes) {
  if (level === "high") {
    if (minutes >= 90) return { score: 35, label: "Deep-work fit", reason: "A longer task makes good use of high energy" };
    if (minutes >= 60) return { score: 24, label: "Good high-energy fit", reason: "A substantial focus block fits high energy" };
    if (minutes >= 30) return { score: 10, label: "Steady progress", reason: "A focused block is a good use of high energy" };
    return { score: -12, label: "Quick task", reason: "A short task is available, though high energy can support deeper work" };
  }
  if (level === "low") {
    if (minutes <= 20) return { score: 40, label: "Quick win", reason: "A short task is a manageable next step" };
    if (minutes <= 35) return { score: 30, label: "Gentle start", reason: "A compact work block keeps the next step achievable" };
    if (minutes <= 60) return { score: 14, label: "Steady step", reason: "This can be split into a smaller first step" };
    if (minutes >= 120) return { score: -20, label: "Long session", reason: "This task may be easier after a smaller first step" };
    return { score: -8, label: "Longer task", reason: "Consider breaking this task into a smaller step" };
  }
  if (minutes >= 25 && minutes <= 75) return { score: 30, label: "Balanced fit", reason: "A moderate task fits a balanced energy level" };
  if (minutes < 25) return { score: 8, label: "Quick progress", reason: "A short task is an easy way to build momentum" };
  if (minutes <= 110) return { score: 8, label: "Steady progress", reason: "This task offers a reasonable focused block" };
  return { score: -10, label: "Long session", reason: "A long task may be better split into smaller blocks" };
}

/**
 * Returns deterministic, explainable task suggestions.
 * Critical and near-deadline tasks are kept ahead of energy-fit suggestions.
 * The function only ranks existing open tasks; it never edits or schedules them.
 */
export function recommendEnergyTasks({ tasks, energyLevel = "medium", now = new Date(), limit = 3 } = {}) {
  if (!Array.isArray(tasks)) throw new Error("An array of tasks is required.");
  if (!["high", "medium", "low"].includes(energyLevel)) throw new Error("Energy level must be high, medium, or low.");
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(nowMs)) throw new Error("A valid current date is required.");

  const ranked = tasks
    .filter(task => task && !["completed", "cancelled"].includes(task.status)
      && (!task.start_at || !Number.isFinite(new Date(task.start_at).getTime()) || new Date(task.start_at).getTime() <= nowMs))
    .map(task => {
      const remainingMinutes = remainingFor(task);
      const deadline = getDeadline(task, nowMs);
      const fit = energyFit(energyLevel, remainingMinutes);
      const priority = priorityWeight[task.priority] ?? priorityWeight.medium;
      const isUrgent = task.priority === "critical" || deadline.urgent;
      const reasons = [];
      if (task.priority === "critical") reasons.push("Critical priority");
      else if (deadline.reason) reasons.push(deadline.reason);
      reasons.push(fit.reason);
      return {
        task,
        remainingMinutes,
        score: priority + deadline.score + fit.score,
        isUrgent,
        fitLabel: fit.label,
        reason: reasons.join(" • "),
        dueTimestamp: task.due_at ? new Date(task.due_at).getTime() : Number.POSITIVE_INFINITY,
      };
    })
    .filter(item => item.remainingMinutes > 0)
    .sort((a, b) =>
      Number(b.isUrgent) - Number(a.isUrgent) ||
      b.score - a.score ||
      a.dueTimestamp - b.dueTimestamp ||
      String(a.task.title || "").localeCompare(String(b.task.title || ""))
    );

  const safeLimit = Math.max(0, Math.floor(Number(limit) || 0));
  const urgent = ranked.filter(item => item.isUrgent);
  const regular = ranked.filter(item => !item.isUrgent);
  return [...urgent, ...regular.slice(0, Math.max(0, safeLimit - urgent.length))];
}
