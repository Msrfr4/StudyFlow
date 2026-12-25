const priorityWeight = { critical: 100, high: 72, medium: 44, low: 20 };

function at(day, clock) {
  const [hours, minutes] = clock.split(":").map(Number);
  const value = new Date(`${day}T00:00:00`);
  value.setHours(hours, minutes, 0, 0);
  return value;
}
function iso(value) { return value.toISOString(); }
function minutesBetween(a, b) { return Math.max(0, Math.floor((b.getTime() - a.getTime()) / 60000)); }
function validRange(start, end) { return Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) && end > start; }
function deadlineOnDate(value, date) {
  if (!value) return null;
  const due = new Date(value);
  const dayStart = at(date, "00:00");
  const nextDay = new Date(dayStart);
  nextDay.setDate(nextDay.getDate() + 1);
  return Number.isFinite(due.getTime()) && due >= dayStart && due < nextDay ? due : null;
}

function deadlineScore(dueAt, now = new Date()) {
  if (!dueAt) return 0;
  const due = new Date(dueAt);
  if (!Number.isFinite(due.getTime())) return 0;
  const days = (due.getTime() - now.getTime()) / 86400000;
  if (days < 0) return 92;
  if (days <= 1) return 72;
  if (days <= 3) return 52;
  if (days <= 7) return 32;
  if (days <= 14) return 14;
  return 0;
}

export function scoreTask(task, now = new Date()) {
  if (task.status === "completed" || task.status === "cancelled") return -Infinity;
  let score = priorityWeight[task.priority] ?? priorityWeight.medium;
  score += deadlineScore(task.due_at, now);
  if (task.category === "Exam preparation" || task.category === "Assignment") score += 8;
  const remaining = Math.max(0, Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0));
  if (remaining > 180) score += 8;
  return score;
}

export function scoreExamTopic(topic, exam, now = new Date()) {
  if (topic.completed) return -Infinity;
  const importance = Math.max(1, Math.min(5, Number(topic.importance || 3)));
  const difficulty = Math.max(1, Math.min(5, Number(topic.difficulty || 3)));
  return 56 + importance * 9 + difficulty * 6 + deadlineScore(exam.starts_at, now);
}

function subtractBusy(slots, busy) {
  let free = slots;
  for (const block of [...busy].sort((a, b) => a.start - b.start)) {
    const next = [];
    for (const slot of free) {
      if (block.end <= slot.start || block.start >= slot.end) { next.push(slot); continue; }
      if (block.start > slot.start) next.push({ start: slot.start, end: block.start });
      if (block.end < slot.end) next.push({ start: block.end, end: slot.end });
    }
    free = next;
  }
  return free.filter(slot => minutesBetween(slot.start, slot.end) >= 1);
}

/**
 * Deterministic, local-first scheduler. It only proposes blocks inside user-provided
 * availability and around fixed busy blocks. It accepts normal tasks and unfinished
 * exam topics, but never mutates the calendar itself.
 */
export function generateStudyPlan({ date, tasks, examTopics = [], availability, busyBlocks = [], sessionMinutes = 45, breakMinutes = 10, maxDailyMinutes = 180, minSessionMinutes = 20, ignoreExpiredDeadlines = false, notBefore = null }) {
  if (!date || !Array.isArray(tasks) || !Array.isArray(examTopics) || !Array.isArray(availability)) {
    throw new Error("A date, tasks, exam topics, and availability are required.");
  }
  const now = at(date, "00:00");
  const normalizedAvailability = availability.map(slot => ({ start: at(date, slot.start), end: at(date, slot.end) })).filter(slot => validRange(slot.start, slot.end));
  const normalizedBusy = busyBlocks.map(block => ({ start: new Date(block.starts_at), end: new Date(block.ends_at) })).filter(block => validRange(block.start, block.end));
  const freeSlots = subtractBusy(normalizedAvailability, normalizedBusy).sort((a, b) => a.start - b.start);

  const taskQueue = tasks.filter(task => !["completed", "cancelled"].includes(task.status))
    .map(task => {
      const due = task.due_at ? new Date(task.due_at) : null;
      const cutoff = ignoreExpiredDeadlines && notBefore ? new Date(notBefore) : now;
      const deadlineAt = due && Number.isFinite(due.getTime()) && due <= cutoff ? null : deadlineOnDate(task.due_at, date);
      return { ...task, kind: "task", remaining: Math.max(0, Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0)), score: scoreTask(task, now), dueSort: task.due_at || "9999", deadlineAt };
    })
    .filter(task => task.remaining > 0);

  const topicQueue = examTopics.filter(item => !item.completed)
    .map(item => ({
      ...item,
      kind: "exam_topic",
      remaining: Math.max(0, Number(item.estimate_minutes || 0)),
      score: scoreExamTopic(item, { starts_at: item.exam_starts_at }, now),
      dueSort: item.exam_starts_at || "9999",
      deadlineAt: deadlineOnDate(item.exam_starts_at, date),
    }))
    .filter(item => item.remaining > 0);

  const queue = [...taskQueue, ...topicQueue]
    .sort((a, b) => b.score - a.score || a.dueSort.localeCompare(b.dueSort));

  const proposals = [];
  let plannedMinutes = 0;
  let sessionCount = 0;
  let cursorWork = 0;

  for (const slot of freeSlots) {
    let cursor = new Date(slot.start);
    while (cursorWork < queue.length && plannedMinutes < maxDailyMinutes) {
      const work = queue[cursorWork];
      if (work.remaining <= 0) { cursorWork += 1; continue; }
      const workEnd = work.deadlineAt && work.deadlineAt < slot.end ? work.deadlineAt : slot.end;
      const availableMinutes = minutesBetween(cursor, workEnd);
      if (availableMinutes < minSessionMinutes) {
        if (work.deadlineAt && work.deadlineAt <= slot.end) { cursorWork += 1; continue; }
        break;
      }
      const dailyRoom = maxDailyMinutes - plannedMinutes;
      const desired = Math.min(sessionMinutes, work.remaining, dailyRoom, availableMinutes);
      if (desired < minSessionMinutes && desired !== work.remaining && desired !== dailyRoom) break;
      if (desired <= 0) break;

      const start = new Date(cursor);
      const end = new Date(cursor.getTime() + desired * 60000);
      const isTopic = work.kind === "exam_topic";
      proposals.push({
        id: `generated-${date}-${proposals.length + 1}-${work.id}`,
        title: isTopic ? `${work.exam_title}: ${work.title}` : work.title,
        block_type: "study",
        task_id: isTopic ? null : work.id,
        exam_topic_id: isTopic && !work.virtual ? work.id : null,
        subject_id: work.subject_id || null,
        starts_at: iso(start),
        ends_at: iso(end),
        locked: 0,
        source: "generated",
      });
      work.remaining -= desired;
      plannedMinutes += desired;
      sessionCount += 1;
      cursor = new Date(end);

      if (work.remaining <= 0) cursorWork += 1;
      if (cursorWork < queue.length && plannedMinutes < maxDailyMinutes && minutesBetween(cursor, workEnd) >= minSessionMinutes + breakMinutes) {
        const breakEnd = new Date(cursor.getTime() + breakMinutes * 60000);
        proposals.push({ id: `generated-${date}-break-${proposals.length + 1}`, title: "Take a short break", block_type: "break", task_id: null, exam_topic_id: null, subject_id: null, starts_at: iso(cursor), ends_at: iso(breakEnd), locked: 0, source: "generated" });
        cursor = breakEnd;
      }
    }
    if (cursorWork >= queue.length || plannedMinutes >= maxDailyMinutes) break;
  }

  const remainingWork = queue.filter(work => work.remaining > 0).map(work => ({
    id: work.id,
    kind: work.kind,
    title: work.kind === "exam_topic" ? `${work.exam_title}: ${work.title}` : work.title,
    remainingMinutes: work.remaining,
    score: work.score,
  }));

  return {
    proposals,
    plannedMinutes,
    remainingTasks: remainingWork,
    remainingTopics: remainingWork.filter(work => work.kind === "exam_topic"),
    unscheduledMinutes: remainingWork.reduce((sum, work) => sum + work.remainingMinutes, 0),
    sessionCount,
  };
}

export function buildAvailability(date, settings, lectures = [], existingBlocks = [], events = []) {
  const weekday = new Date(`${date}T12:00:00`).getDay();
  const availableDays = settings.available_days || [1, 2, 3, 4, 5, 6];
  if (!availableDays.includes(weekday)) return { availability: [], busyBlocks: [...existingBlocks, ...events] };
  const availability = [{ start: settings.availability_start || "16:00", end: settings.availability_end || "22:00" }];
  const busyBlocks = [...existingBlocks, ...events];
  for (const lecture of lectures.filter(item => Number(item.weekday) === weekday)) {
    busyBlocks.push({ starts_at: `${date}T${lecture.start_time}:00`, ends_at: `${date}T${lecture.end_time}:00` });
  }
  return { availability, busyBlocks };
}


function dateKeyFromLocal(value) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function addCalendarDays(date, offset) {
  const value = new Date(`${date}T12:00:00`);
  value.setDate(value.getDate() + offset);
  return dateKeyFromLocal(value);
}
function clockFromLocal(value) {
  return `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
}

/**
 * Builds a multi-day plan while carrying task and exam-topic progress forward.
 * Existing manual and locked blocks remain busy time; only generated proposals
 * are returned, leaving the caller to request explicit approval before saving.
 */
export function generateStudyWeek({
  startDate,
  days = 7,
  tasks,
  examTopics = [],
  settings,
  lectures = [],
  existingBlocks = [],
  notBefore = null,
  ignoreExpiredDeadlines = false,
}) {
  if (!startDate || !Array.isArray(tasks) || !Array.isArray(examTopics) || !settings) {
    throw new Error("A start date, tasks, exam topics, and study settings are required.");
  }
  const dayCount = Math.max(1, Math.min(14, Math.floor(Number(days) || 7)));
  const taskRemainders = tasks.map(task => ({
    ...task,
    remainingMinutes: Math.max(0, Number(task.estimate_minutes || 0) - Number(task.actual_minutes || 0)),
  }));
  const topicRemainders = examTopics.map(topic => ({
    ...topic,
    remainingMinutes: Math.max(0, Number(topic.estimate_minutes || 0)),
  }));
  const proposals = [];
  const dailySummaries = [];
  let totalPlannedMinutes = 0;
  let totalSessions = 0;

  for (let offset = 0; offset < dayCount; offset += 1) {
    const date = addCalendarDays(startDate, offset);
    const dayTasks = taskRemainders.filter(task => task.remainingMinutes > 0).map(task => ({
      ...task,
      actual_minutes: Math.max(0, Number(task.estimate_minutes || 0) - task.remainingMinutes),
    }));
    const dayTopics = topicRemainders.filter(topic => topic.remainingMinutes > 0)
      .filter(topic => !topic.exam_starts_at || dateKeyFromLocal(new Date(topic.exam_starts_at)) >= date)
      .map(topic => ({ ...topic, estimate_minutes: topic.remainingMinutes }));

    const dayBlocks = existingBlocks.filter(block => dateKeyFromLocal(new Date(block.starts_at)) === date);
    const { availability: baseAvailability, busyBlocks } = buildAvailability(
      date,
      settings,
      lectures,
      dayBlocks.filter(block => Number(block.locked) === 1 || block.source !== "generated" || block.status === "completed"),
      [],
    );
    let availability = baseAvailability;
    if (offset === 0 && notBefore) {
      const cutoff = new Date(notBefore);
      if (Number.isFinite(cutoff.getTime()) && dateKeyFromLocal(cutoff) === date) {
        const roundedCutoff = new Date(Math.ceil(cutoff.getTime() / 60000) * 60000);
        availability = baseAvailability.map(slot => {
          const slotStart = at(date, slot.start);
          const start = roundedCutoff > slotStart ? roundedCutoff : slotStart;
          return { ...slot, start: clockFromLocal(start) };
        }).filter(slot => at(date, slot.end) > at(date, slot.start));
      }
    }

    const result = generateStudyPlan({
      date,
      tasks: dayTasks,
      examTopics: dayTopics,
      availability,
      busyBlocks,
      sessionMinutes: settings.preferred_session_minutes || 45,
      breakMinutes: settings.short_break_minutes || 10,
      maxDailyMinutes: settings.daily_goal_minutes || 180,
      ignoreExpiredDeadlines,
      notBefore,
    });

    for (const block of result.proposals) {
      proposals.push(block);
      if (block.block_type !== "study") continue;
      const minutes = minutesBetween(new Date(block.starts_at), new Date(block.ends_at));
      if (block.task_id) {
        const task = taskRemainders.find(item => item.id === block.task_id);
        if (task) task.remainingMinutes = Math.max(0, task.remainingMinutes - minutes);
      }
      if (block.exam_topic_id) {
        const topic = topicRemainders.find(item => item.id === block.exam_topic_id);
        if (topic) topic.remainingMinutes = Math.max(0, topic.remainingMinutes - minutes);
      }
    }

    totalPlannedMinutes += result.plannedMinutes;
    totalSessions += result.sessionCount;
    dailySummaries.push({
      date,
      plannedMinutes: result.plannedMinutes,
      sessionCount: result.sessionCount,
      unscheduledMinutes: result.unscheduledMinutes,
    });
  }

  const remainingTasks = taskRemainders.filter(task => task.remainingMinutes > 0).map(task => ({
    id: task.id,
    kind: "task",
    title: task.title,
    remainingMinutes: task.remainingMinutes,
    score: scoreTask({ ...task, actual_minutes: Number(task.estimate_minutes || 0) - task.remainingMinutes }, at(startDate, "00:00")),
  }));
  const remainingTopics = topicRemainders.filter(topic => topic.remainingMinutes > 0).map(topic => ({
    id: topic.id,
    kind: "exam_topic",
    title: topic.title,
    remainingMinutes: topic.remainingMinutes,
    score: scoreExamTopic(topic, { starts_at: topic.exam_starts_at }, at(startDate, "00:00")),
  }));

  return {
    proposals,
    dailySummaries,
    plannedMinutes: totalPlannedMinutes,
    sessionCount: totalSessions,
    remainingTasks: [...remainingTasks, ...remainingTopics],
    unscheduledMinutes: [...remainingTasks, ...remainingTopics].reduce((sum, item) => sum + item.remainingMinutes, 0),
    startDate,
    endDate: addCalendarDays(startDate, dayCount),
    days: dayCount,
  };
}
