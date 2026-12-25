import { generateStudyWeek } from "./scheduler.js";

function localDateKey(value) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}
function addCalendarDays(date, offset) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + offset);
  return localDateKey(value);
}
function isValidDate(value) {
  return value instanceof Date && Number.isFinite(value.getTime());
}
function blockKey(block) {
  if (block.task_id) return `task:${block.task_id}`;
  if (block.exam_topic_id) return `topic:${block.exam_topic_id}`;
  return null;
}
function itemKey(kind, id) {
  return `${kind === "task" ? "task" : "topic"}:${id}`;
}
function blockTime(block) {
  return {
    start: new Date(block.starts_at),
    end: new Date(block.ends_at),
  };
}
function toProposal(block) {
  return {
    id: block.id,
    title: block.title,
    block_type: block.block_type,
    task_id: block.task_id || null,
    exam_topic_id: block.exam_topic_id || null,
    subject_id: block.subject_id || null,
    starts_at: block.starts_at,
    ends_at: block.ends_at,
    locked: Number(block.locked || 0),
    source: "generated",
  };
}

/**
 * Builds a reviewable recovery plan for unfinished work whose planned session
 * has already passed or whose task deadline has elapsed. Existing future
 * generated blocks for unrelated work are preserved and treated as busy time.
 * The function is pure: it never writes to the calendar or mutates its inputs.
 */
export function buildMissedWorkPlan({
  now,
  horizon = "week",
  tasks = [],
  examTopics = [],
  settings,
  lectures = [],
  existingBlocks = [],
}) {
  const nowDate = now instanceof Date ? new Date(now) : new Date(now);
  if (!isValidDate(nowDate)) throw new Error("A valid current date and time are required.");
  if (!settings || !Array.isArray(tasks) || !Array.isArray(examTopics) || !Array.isArray(existingBlocks)) {
    throw new Error("Tasks, exam topics, settings, and existing blocks are required.");
  }
  if (horizon !== "today" && horizon !== "week") throw new Error("The replan horizon must be today or week.");

  const startDate = localDateKey(nowDate);
  const days = horizon === "today" ? 1 : 7;
  const endDate = addCalendarDays(startDate, days - 1);
  const rangeBlocks = existingBlocks.filter(block => {
    const start = new Date(block.starts_at);
    return isValidDate(start) && localDateKey(start) >= startDate && localDateKey(start) <= endDate;
  });
  const activeTasks = tasks.filter(task => !["completed", "cancelled"].includes(task.status) && Number(task.locked || 0) !== 1);
  const activeTaskIds = new Set(tasks.filter(task => !["completed", "cancelled"].includes(task.status)).map(task => task.id));
  const openTopics = examTopics.filter(topic => !topic.completed);
  const openTopicIds = new Set(openTopics.map(topic => topic.id));

  const missedKeys = new Set();
  const missedPastBlocks = existingBlocks.filter(block => {
    const { start, end } = blockTime(block);
    return block.source === "generated"
      && Number(block.locked || 0) !== 1
      && block.block_type === "study"
      && block.status === "planned"
      && isValidDate(start)
      && isValidDate(end)
      && end <= nowDate;
  });
  for (const block of missedPastBlocks) {
    const key = blockKey(block);
    if (key) missedKeys.add(key);
  }

  for (const task of activeTasks) {
    if (!task.due_at) continue;
    const due = new Date(task.due_at);
    if (isValidDate(due) && due <= nowDate) missedKeys.add(itemKey("task", task.id));
  }
  for (const topic of openTopics) {
    const examTime = new Date(topic.exam_starts_at);
    const hasPlannedBlock = existingBlocks.some(block =>
      block.source === "generated"
      && block.status === "planned"
      && block.exam_topic_id === topic.id
      && Number(block.locked || 0) !== 1
    );
    if (hasPlannedBlock && (!isValidDate(examTime) || examTime <= nowDate)) {
      missedKeys.add(itemKey("exam_topic", topic.id));
    }
  }

  const missedTasks = activeTasks.filter(task => missedKeys.has(itemKey("task", task.id)));
  const missedTopicCandidates = openTopics.filter(topic => missedKeys.has(itemKey("exam_topic", topic.id)));
  const expiredTopics = missedTopicCandidates.filter(topic => {
    const examTime = new Date(topic.exam_starts_at);
    return !isValidDate(examTime) || examTime <= nowDate;
  });
  const schedulableTopics = missedTopicCandidates.filter(topic => {
    const examTime = new Date(topic.exam_starts_at);
    return isValidDate(examTime) && examTime > nowDate;
  });

  const missedItemKeys = new Set([
    ...missedTasks.map(task => itemKey("task", task.id)),
    ...missedTopicCandidates.map(topic => itemKey("exam_topic", topic.id)),
  ]);

  if (!missedTasks.length && !missedTopicCandidates.length) {
    return {
      status: "nothing_to_replan",
      horizon,
      startDate,
      endDate,
      proposals: [],
      newProposals: [],
      retainedBlocks: [],
      movedItems: [],
      unscheduled: [],
      missedCount: 0,
      retainedCount: 0,
      plannedMinutes: 0,
      message: "No missed study work was found in the selected period.",
    };
  }

  const retainedBlocks = rangeBlocks.filter(block => {
    if (block.source !== "generated" || Number(block.locked || 0) === 1 || block.status !== "planned") return false;
    const { start, end } = blockTime(block);
    if (!isValidDate(start) || !isValidDate(end) || end <= nowDate) return false;
    const key = blockKey(block);
    const inProgress = start <= nowDate && end > nowDate;
    if (key && missedItemKeys.has(key) && !inProgress) return false;
    if (block.task_id && !activeTaskIds.has(block.task_id)) return false;
    if (block.exam_topic_id && !openTopicIds.has(block.exam_topic_id)) return false;
    return true;
  });

  // Existing generated blocks are normally replaceable. Mark only the unrelated
  // future blocks as fixed inputs so the shared scheduler places new work around them.
  const retainedIds = new Set(retainedBlocks.map(block => block.id));
  const schedulingBlocks = rangeBlocks
    .filter(block => block.source !== "generated" || Number(block.locked || 0) === 1 || block.status === "completed" || retainedIds.has(block.id))
    .map(block => retainedIds.has(block.id) ? { ...block, source: "retained" } : block);

  const weekly = generateStudyWeek({
    startDate,
    days,
    tasks: missedTasks,
    examTopics: schedulableTopics,
    settings,
    lectures,
    existingBlocks: schedulingBlocks,
    notBefore: nowDate.toISOString(),
    ignoreExpiredDeadlines: true,
  });

  const newProposals = weekly.proposals.map((block, index) => ({
    ...block,
    id: `replan-${new Date(block.starts_at).getTime()}-${index + 1}-${String(block.task_id || block.exam_topic_id || "break").replace(/[^a-zA-Z0-9_-]/g, "-")}`,
  }));
  const retainedProposals = retainedBlocks.map(toProposal);
  const proposals = [...newProposals, ...retainedProposals]
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at) || a.ends_at.localeCompare(b.ends_at));

  const movedGroups = new Map();
  for (const block of newProposals.filter(item => item.block_type === "study")) {
    const key = block.task_id ? itemKey("task", block.task_id) : block.exam_topic_id ? itemKey("exam_topic", block.exam_topic_id) : null;
    if (!key) continue;
    const current = movedGroups.get(key) || [];
    current.push(block);
    movedGroups.set(key, current);
  }
  const oldBlocksByKey = new Map();
  for (const block of existingBlocks) {
    const key = blockKey(block);
    if (!key || !missedItemKeys.has(key) || block.source !== "generated" || block.block_type !== "study" || block.status !== "planned" || Number(block.locked || 0) === 1) continue;
    const { start, end } = blockTime(block);
    if (!isValidDate(start) || !isValidDate(end)) continue;
    if (start <= nowDate && end > nowDate) continue;
    const startsInsideHorizon = localDateKey(start) >= startDate && localDateKey(start) <= endDate;
    if (end > nowDate && !startsInsideHorizon) continue;
    const current = oldBlocksByKey.get(key) || [];
    current.push(block);
    oldBlocksByKey.set(key, current);
  }

  const itemByKey = new Map([
    ...missedTasks.map(task => [itemKey("task", task.id), { id: task.id, kind: "task", title: task.title }]),
    ...missedTopicCandidates.map(topic => [itemKey("exam_topic", topic.id), { id: topic.id, kind: "exam_topic", title: topic.title }]),
  ]);
  const movedItems = [...movedGroups.entries()].map(([key, nextBlocks]) => {
    const item = itemByKey.get(key);
    const previous = oldBlocksByKey.get(key) || [];
    return {
      ...item,
      previous: previous.map(block => ({ starts_at: block.starts_at, ends_at: block.ends_at })),
      next: nextBlocks.map(block => ({ starts_at: block.starts_at, ends_at: block.ends_at })),
      plannedMinutes: nextBlocks.reduce((sum, block) => sum + Math.round((new Date(block.ends_at) - new Date(block.starts_at)) / 60000), 0),
    };
  }).sort((a, b) => a.title.localeCompare(b.title));

  const unscheduled = weekly.remainingTasks.map(item => ({
    ...item,
    reason: "not_enough_capacity",
    explanation: "There is not enough available study time inside this planning window.",
  }));
  for (const topic of expiredTopics) {
    unscheduled.push({
      id: topic.id,
      kind: "exam_topic",
      title: topic.title,
      remainingMinutes: Math.max(0, Number(topic.estimate_minutes || 0)),
      reason: "exam_passed",
      explanation: "This exam has already started or passed, so StudyFlow will not schedule preparation after its cutoff.",
    });
  }

  return {
    status: "ready",
    horizon,
    startDate,
    endDate,
    proposals,
    newProposals,
    retainedBlocks: retainedBlocks.map(block => ({
      id: block.id,
      title: block.title,
      block_type: block.block_type,
      task_id: block.task_id || null,
      starts_at: block.starts_at,
      ends_at: block.ends_at,
    })),
    movedItems,
    unscheduled,
    missedCount: missedTasks.length + missedTopicCandidates.length,
    retainedCount: retainedBlocks.length,
    plannedMinutes: weekly.plannedMinutes,
    message: newProposals.length
      ? `Prepared a preview for ${missedTasks.length + missedTopicCandidates.length} missed item(s). Existing unrelated generated blocks are retained.`
      : "Missed work was found, but no new study session fits the available time. Your current schedule has not been changed.",
  };
}
