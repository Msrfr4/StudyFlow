import { generateStudyWeek } from "./scheduler.js";

function localDateKey(value) {
  return value.getFullYear() + "-" + String(value.getMonth() + 1).padStart(2, "0") + "-" + String(value.getDate()).padStart(2, "0");
}

function addDays(date, offset) {
  const value = new Date(date + "T12:00:00");
  value.setDate(value.getDate() + offset);
  return localDateKey(value);
}

function isActive(block) {
  return !["completed", "cancelled"].includes(block.status);
}

function validTime(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

function isRunning(block, now) {
  const start = validTime(block.starts_at);
  const end = validTime(block.ends_at);
  return start !== null && end !== null && start <= now.getTime() && end > now.getTime();
}

function workKey(item) {
  const topicId = item.exam_topic_id || item.virtual_exam_topic_id;
  return topicId ? "topic:" + topicId : item.task_id ? "task:" + item.task_id : null;
}

function titleForTask(task) {
  return task.title;
}

function titleForTopic(topic) {
  return topic.exam_title ? topic.exam_title + ": " + topic.title : topic.title;
}

function stableHash(value) {
  let hash = 2166136261;
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(36);
}

/**
 * Build a review-only recovery proposal for unfinished work that was missed.
 * Only generated blocks linked to the selected work are replaced. Unlinked,
 * unrelated, locked, manual and currently-running blocks remain in place.
 */
export function buildMissedWorkReplan({
  now = new Date(),
  horizonDays = 7,
  tasks = [],
  examTopics = [],
  settings,
  lectures = [],
  existingBlocks = [],
} = {}) {
  const currentNow = now instanceof Date ? new Date(now.getTime()) : new Date(now);
  if (!Number.isFinite(currentNow.getTime())) throw new Error("A valid current date is required.");
  if (!Array.isArray(tasks) || !Array.isArray(examTopics) || !Array.isArray(existingBlocks) || !settings) {
    throw new Error("Tasks, exam topics, existing blocks, and study settings are required.");
  }

  const days = Number(horizonDays) === 1 ? 1 : 7;
  const startDate = localDateKey(currentNow);
  const endDate = addDays(startDate, days - 1);
  const inRange = block => {
    const start = validTime(block.starts_at);
    return start !== null && localDateKey(new Date(start)) >= startDate && localDateKey(new Date(start)) <= endDate;
  };

  const activeStudyBlocks = existingBlocks.filter(block =>
    block.block_type === "study" && isActive(block) &&
    validTime(block.ends_at) !== null && validTime(block.starts_at) !== null
  );
  // Virtual general-preparation topics (exams without chapters) have no
  // database row, so their generated blocks carry no exam_topic_id. The
  // only identity a saved block has is its generated title + subject;
  // match on that, and only when exactly one virtual topic fits, so an
  // ambiguous title can never steal another exam's block.
  const virtualTopics = examTopics.filter(topic => topic.virtual && !topic.completed);
  const matchVirtualTopic = block => {
    if (!block || block.task_id || block.exam_topic_id || block.source !== "generated") return null;
    const candidates = virtualTopics.filter(topic =>
      titleForTopic(topic) === block.title &&
      (topic.subject_id || null) === (block.subject_id || null));
    return candidates.length === 1 ? candidates[0] : null;
  };
  const blockWorkKey = block => workKey(block) || (() => {
    const topic = matchVirtualTopic(block);
    return topic ? "topic:" + topic.id : null;
  })();

  const missedTaskReasons = new Map();
  const missedTopicReasons = new Map();

  for (const task of tasks) {
    if (["completed", "cancelled"].includes(task.status)) continue;
    const remaining = Math.max(0, Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0));
    if (remaining <= 0) continue;
    const due = task.due_at ? validTime(task.due_at) : null;
    const missedBlock = activeStudyBlocks.some(block =>
      block.task_id === task.id && validTime(block.ends_at) < currentNow.getTime()
    );
    const reasons = [];
    if (due !== null && due < currentNow.getTime()) reasons.push("The task deadline has passed");
    if (missedBlock) reasons.push("A planned study session was missed");
    if (reasons.length) missedTaskReasons.set(task.id, reasons.join(" · "));
  }

  for (const topic of examTopics) {
    if (topic.completed) continue;
    const examTime = topic.exam_starts_at ? validTime(topic.exam_starts_at) : null;
    if (examTime !== null && examTime <= currentNow.getTime()) continue;
    const missedBlock = activeStudyBlocks.some(block =>
      (block.exam_topic_id === topic.id || matchVirtualTopic(block)?.id === topic.id) &&
      validTime(block.ends_at) < currentNow.getTime()
    );
    if (missedBlock) missedTopicReasons.set(topic.id, "A planned study session was missed");
  }

  const generatedStudyBlocksInRange = existingBlocks.filter(block =>
    block.source === "generated" && Number(block.locked) !== 1 &&
    block.block_type === "study" && block.status === "planned" &&
    isActive(block) && inRange(block)
  );

  const taskIds = new Set(missedTaskReasons.keys());
  const topicIds = new Set(missedTopicReasons.keys());
  for (const block of generatedStudyBlocksInRange) {
    if (block.task_id) taskIds.add(block.task_id);
    if (block.exam_topic_id) topicIds.add(block.exam_topic_id);
    const virtualTopic = matchVirtualTopic(block);
    if (virtualTopic) topicIds.add(virtualTopic.id);
  }

  const missedWork = [
    ...tasks.filter(task => missedTaskReasons.has(task.id)).map(task => ({
      id: task.id,
      kind: "task",
      title: titleForTask(task),
      reason: missedTaskReasons.get(task.id),
    })),
    ...examTopics.filter(topic => missedTopicReasons.has(topic.id)).map(topic => ({
      id: topic.id,
      kind: "exam_topic",
      title: titleForTopic(topic),
      reason: missedTopicReasons.get(topic.id),
    })),
  ].sort((a, b) => a.title.localeCompare(b.title));

  if (!missedWork.length) {
    return {
      status: "nothing_to_replan",
      startDate,
      endDate,
      days,
      missedWork: [],
      changes: [],
      newlyScheduled: [],
      unscheduledWork: [],
      proposals: [],
      replaceBlockIds: [],
      plannedMinutes: 0,
      sessionCount: 0,
      movedCount: 0,
      retainedCount: 0,
    };
  }

  const candidateTasks = tasks.filter(task =>
    taskIds.has(task.id) &&
    !["completed", "cancelled"].includes(task.status) &&
    Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0) > 0
  );
  const candidateTopics = examTopics.filter(topic =>
    topicIds.has(topic.id) && !topic.completed &&
    (!topic.exam_starts_at || (validTime(topic.exam_starts_at) !== null && validTime(topic.exam_starts_at) > currentNow.getTime()))
  );
  const candidateTaskIds = new Set(candidateTasks.map(task => task.id));
  const candidateTopicIds = new Set(candidateTopics.map(topic => topic.id));

  // Only delete generated study blocks whose underlying work is part of this
  // proposal. Unlinked or otherwise unrelated generated blocks remain busy.
  const replaceableGeneratedBlocks = generatedStudyBlocksInRange.filter(block =>
    !isRunning(block, currentNow) && (
      (block.task_id && candidateTaskIds.has(block.task_id)) ||
      (block.exam_topic_id && candidateTopicIds.has(block.exam_topic_id)) ||
      (matchVirtualTopic(block) && candidateTopicIds.has(matchVirtualTopic(block).id))
    )
  );
  const replaceableKeys = new Set(replaceableGeneratedBlocks.map(blockWorkKey).filter(Boolean));
  const replaceableBreakEndTimes = new Set(replaceableGeneratedBlocks.map(block => validTime(block.ends_at)).filter(value => value !== null));
  const generatedBreakBlocks = existingBlocks.filter(block => {
    if (block.source !== "generated" || Number(block.locked) === 1 ||
      block.block_type !== "break" || block.status !== "planned" ||
      !inRange(block) || isRunning(block, currentNow)) return false;
    const breakStart = validTime(block.starts_at);
    return breakStart !== null && replaceableBreakEndTimes.has(breakStart);
  });
  const replaceBlockIds = [...replaceableGeneratedBlocks, ...generatedBreakBlocks].map(block => block.id);
  const replaceableBreakIdsById = new Set(generatedBreakBlocks.map(block => block.id));

  // Keep in-progress sessions, completed/non-planned generated records, and
  // unrelated generated study/break blocks busy or untouched during regeneration.
  const schedulerBlocks = existingBlocks.map(block => {
    const running = isRunning(block, currentNow);
    const unrelatedGeneratedStudy = block.source === "generated" &&
      block.block_type === "study" && isActive(block) && inRange(block) &&
      !replaceableKeys.has(blockWorkKey(block));
    const protectedGeneratedStudy = block.source === "generated" &&
      block.block_type === "study" && isActive(block) && inRange(block) &&
      block.status !== "planned";
    const preservedGeneratedBreak = block.source === "generated" &&
      block.block_type === "break" && isActive(block) && inRange(block) &&
      !replaceableBreakIdsById.has(block.id);
    return (running && block.source === "generated") || unrelatedGeneratedStudy ||
      protectedGeneratedStudy || preservedGeneratedBreak
      ? { ...block, locked: 1 }
      : block;
  });

  // The weekly scheduler normally protects deadlines that fall later today.
  // For recovery, a deadline that has already passed must still be schedulable.
  // Shift only the in-memory scheduling copy to yesterday; stored task data and
  // overdue ranking remain unchanged.
  const schedulerTasks = candidateTasks.map(task => {
    const due = task.due_at ? validTime(task.due_at) : null;
    if (due !== null && due < currentNow.getTime() && localDateKey(new Date(due)) === startDate) {
      return { ...task, due_at: addDays(startDate, -1) + "T23:59:59" };
    }
    return task;
  });

  const result = generateStudyWeek({
    startDate,
    days,
    tasks: schedulerTasks,
    examTopics: candidateTopics,
    settings,
    lectures,
    existingBlocks: schedulerBlocks,
    notBefore: currentNow.toISOString(),
  });

  // Prefix proposal IDs with a deterministic fingerprint of the current inputs.
  // This prevents a new proposal from colliding with a completed generated block
  // that must remain in the database when the selected range is replaced.
  const fingerprint = stableHash(JSON.stringify({
    startDate,
    days,
    now: currentNow.toISOString(),
    tasks: candidateTasks.map(task => [task.id, task.status, task.estimate_minutes, task.actual_minutes]),
    topics: candidateTopics.map(topic => [topic.id, topic.completed, topic.estimate_minutes]),
    blocks: existingBlocks.map(block => [block.id, block.status, block.starts_at, block.ends_at, block.locked, block.source]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  }));
  const safeProposals = result.proposals.map(block => ({ ...block, id: "replan-" + fingerprint + "-" + block.id }));
  const studyProposals = safeProposals.filter(block => block.block_type === "study");
  const usedProposalIndexes = new Set();
  const changes = replaceableGeneratedBlocks.map(block => {
    const key = blockWorkKey(block);
    const options = studyProposals
      .map((proposal, index) => ({ proposal, index }))
      .filter(item => workKey(item.proposal) === key && !usedProposalIndexes.has(item.index));
    const same = options.find(item =>
      validTime(item.proposal.starts_at) === validTime(block.starts_at) &&
      validTime(item.proposal.ends_at) === validTime(block.ends_at)
    );
    const replacement = same || options[0] || null;
    if (replacement) usedProposalIndexes.add(replacement.index);
    const status = same ? "retained" : replacement ? "moved" : "not_placed";
    return {
      id: block.id,
      title: block.title,
      status,
      fromStart: block.starts_at,
      fromEnd: block.ends_at,
      toStart: replacement?.proposal.starts_at ?? null,
      toEnd: replacement?.proposal.ends_at ?? null,
    };
  });

  const missedByKey = new Map(missedWork.map(item => [
    item.kind === "task" ? "task:" + item.id : "topic:" + item.id,
    item,
  ]));
  const newlyScheduled = studyProposals.flatMap((proposal, index) => {
    if (usedProposalIndexes.has(index)) return [];
    const key = workKey(proposal);
    if (!key) return [];
    const missed = missedByKey.get(key);
    return [{
      id: proposal.task_id || proposal.exam_topic_id || proposal.virtual_exam_topic_id || key,
      kind: proposal.exam_topic_id || proposal.virtual_exam_topic_id ? "exam_topic" : "task",
      title: proposal.title,
      reason: missed?.reason || "Additional session for remaining estimated work",
      startsAt: proposal.starts_at,
      endsAt: proposal.ends_at,
    }];
  });

  return {
    status: "ready",
    startDate,
    endDate,
    days,
    missedWork,
    changes,
    newlyScheduled,
    unscheduledWork: result.remainingTasks,
    proposals: safeProposals,
    replaceBlockIds,
    plannedMinutes: result.plannedMinutes,
    sessionCount: result.sessionCount,
    movedCount: changes.filter(item => item.status === "moved").length,
    retainedCount: changes.filter(item => item.status === "retained").length,
  };
}
