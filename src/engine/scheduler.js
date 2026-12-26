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

function remainingMinutes(estimate, actual = 0) {
  const value = Number(estimate || 0) - Number(actual || 0);
  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : 0;
}
function positiveMinutes(value, fallback) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number > 0 ? number : fallback;
}
function nonNegativeMinutes(value, fallback) {
  const number = Math.floor(Number(value));
  return Number.isFinite(number) && number >= 0 ? number : fallback;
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
  const remaining = remainingMinutes(task.estimate_minutes, task.actual_minutes);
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
export function generateStudyPlan({ date, tasks, examTopics = [], availability, busyBlocks = [], sessionMinutes = 45, breakMinutes = 10, maxDailyMinutes = 180, minSessionMinutes = 20, now: nowInput = null }) {
  if (!date || !Array.isArray(tasks) || !Array.isArray(examTopics) || !Array.isArray(availability)) {
    throw new Error("A date, tasks, exam topics, and availability are required.");
  }
  // Corrupt/hand-edited settings must never produce overlapping or
  // backwards blocks: a negative break used to move the cursor backwards
  // and stack sessions on top of each other.
  sessionMinutes = positiveMinutes(sessionMinutes, 45);
  breakMinutes = nonNegativeMinutes(breakMinutes, 10);
  maxDailyMinutes = nonNegativeMinutes(maxDailyMinutes, 180);
  minSessionMinutes = positiveMinutes(minSessionMinutes, 20);
  const now = at(date, "00:00");
  // Planning for today must not propose times that have already passed
  // (applying such a proposal is rejected as expired). Callers may pass
  // `now` explicitly; the weekly planner passes notBefore instead.
  const current = nowInput ? new Date(nowInput) : new Date();
  const clipFrom = Number.isFinite(current.getTime()) && dateKeyFromLocal(current) === date
    ? new Date(Math.ceil(current.getTime() / 60000) * 60000)
    : null;
  const normalizedAvailability = availability.map(slot => ({ start: at(date, slot.start), end: at(date, slot.end) })).filter(slot => validRange(slot.start, slot.end))
    .map(slot => clipFrom && slot.start < clipFrom ? { start: clipFrom, end: slot.end } : slot)
    .filter(slot => validRange(slot.start, slot.end));
  const normalizedBusy = busyBlocks.map(block => ({ start: new Date(block.starts_at), end: new Date(block.ends_at) })).filter(block => validRange(block.start, block.end));
  const freeSlots = subtractBusy(normalizedAvailability, normalizedBusy).sort((a, b) => a.start - b.start);

  const taskQueue = tasks.filter(task => !["completed", "cancelled"].includes(task.status))
    // A task that has not started yet (start_at on a later day) is not
    // schedulable today; the weekly planner picks it up on its start day.
    .filter(task => {
      if (!task.start_at) return true;
      const startAt = new Date(task.start_at);
      return !Number.isFinite(startAt.getTime()) || dateKeyFromLocal(startAt) <= date;
    })
    .map(task => ({ ...task, kind: "task", remaining: remainingMinutes(task.estimate_minutes, task.actual_minutes), score: scoreTask(task, now), dueSort: task.due_at || "9999", deadlineAt: deadlineOnDate(task.due_at, date) }))
    .filter(task => task.remaining > 0);

  const topicQueue = examTopics.filter(item => !item.completed)
    // Preparation for an exam that already happened on an earlier day is
    // not schedulable work (same-day exams are capped at the start time
    // below; overdue *tasks* stay schedulable, exams do not).
    .filter(item => {
      if (!item.exam_starts_at) return true;
      const examAt = new Date(item.exam_starts_at);
      return !Number.isFinite(examAt.getTime()) || dateKeyFromLocal(examAt) >= date;
    })
    .map(item => ({
      ...item,
      kind: "exam_topic",
      remaining: remainingMinutes(item.estimate_minutes),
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
      // Exam preparation stops at the exam start. A task deadline only
      // caps the session while it is still ahead: a task due earlier
      // today (or one whose deadline passes mid-plan) remains schedulable
      // late, exactly like a task that was due yesterday.
      const deadlineCaps = work.deadlineAt && (work.kind === "exam_topic" || cursor < work.deadlineAt);
      const workEnd = deadlineCaps && work.deadlineAt < slot.end ? work.deadlineAt : slot.end;
      const availableMinutes = minutesBetween(cursor, workEnd);
      if (availableMinutes < minSessionMinutes) {
        if (work.kind === "exam_topic" && work.deadlineAt && work.deadlineAt <= slot.end) { cursorWork += 1; continue; }
        if (deadlineCaps && work.deadlineAt <= slot.end && work.remaining > availableMinutes) {
          // Too little time before the deadline for a useful session;
          // retry this work after the deadline instead of dropping it.
          // The gap is smaller than a minimum session, so nothing else
          // in the sequential queue could use it either.
          cursor = new Date(work.deadlineAt);
          continue;
        }
        // A tiny remainder that fits before the deadline still schedules
        // via the desired-length exception below.
        if (work.remaining > availableMinutes) break;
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
        // Virtual general-preparation topics have no database row, so
        // exam_topic_id must stay null (foreign key). This separate
        // identity lets the weekly planner and the missed-work replan
        // track the same work across days; it is never persisted
        // (the Rust command ignores unknown proposal fields).
        virtual_exam_topic_id: isTopic && work.virtual ? work.id : null,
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
      // A break must not eat the last usable minutes before the *next*
      // item's deadline (e.g. an exam starting soon): measure the room
      // against the next item's cap, not the previous item's.
      const nextWork = queue[cursorWork];
      const nextCap = nextWork?.deadlineAt && (nextWork.kind === "exam_topic" || cursor < nextWork.deadlineAt)
        ? nextWork.deadlineAt : slot.end;
      const breakRoomEnd = nextCap < slot.end ? nextCap : slot.end;
      if (breakMinutes > 0 && cursorWork < queue.length && plannedMinutes < maxDailyMinutes && minutesBetween(cursor, breakRoomEnd) >= minSessionMinutes + breakMinutes) {
        const breakEnd = new Date(cursor.getTime() + breakMinutes * 60000);
        proposals.push({ id: `generated-${date}-break-${proposals.length + 1}`, title: "Take a short break", block_type: "break", task_id: null, exam_topic_id: null, virtual_exam_topic_id: null, subject_id: null, starts_at: iso(cursor), ends_at: iso(breakEnd), locked: 0, source: "generated" });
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
    // Lecture times are stored as HH:MM, but a restored/hand-edited row
    // may carry HH:MM:SS; appending ":00" blindly made that busy block
    // unparseable and the planner scheduled straight through the lecture.
    const clock = value => {
      const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(String(value || ""));
      return match ? `${match[1]}:${match[2]}` : null;
    };
    const start = clock(lecture.start_time);
    const end = clock(lecture.end_time);
    if (start && end && end > start) {
      busyBlocks.push({ starts_at: `${date}T${start}:00`, ends_at: `${date}T${end}:00` });
    }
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
}) {
  if (!startDate || !Array.isArray(tasks) || !Array.isArray(examTopics) || !settings) {
    throw new Error("A start date, tasks, exam topics, and study settings are required.");
  }
  const dayCount = Math.max(1, Math.min(14, Math.floor(Number(days) || 7)));
  const taskRemainders = tasks.map(task => ({
    ...task,
    remainingMinutes: remainingMinutes(task.estimate_minutes, task.actual_minutes),
  }));
  const topicRemainders = examTopics.map(topic => ({
    ...topic,
    remainingMinutes: remainingMinutes(topic.estimate_minutes),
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
    let { availability, busyBlocks } = buildAvailability(
      date,
      settings,
      lectures,
      // Locked/manual blocks are busy, and so are generated blocks that
      // applying a plan preserves: completed history and a session
      // running right now. Proposals must not be placed on top of those.
      // Only unlocked planned generated blocks are replaceable (not
      // busy), and a cancelled block frees its time again.
      dayBlocks.filter(block => Number(block.locked) === 1 || block.source !== "generated"
        || block.status === "completed"
        || (notBefore && new Date(block.starts_at) <= new Date(notBefore) && new Date(block.ends_at) > new Date(notBefore))),
      [],
    );

    // When planning from today, do not put work into a time slot that has
    // already passed (applying it would be rejected as expired). The
    // replan passes notBefore explicitly; a plain week plan defaults to
    // now, which only clips when the start date really is today.
    const effectiveNotBefore = notBefore || new Date().toISOString();
    if (offset === 0 && effectiveNotBefore) {
      const earliest = new Date(effectiveNotBefore);
      if (Number.isFinite(earliest.getTime()) && dateKeyFromLocal(earliest) === date) {
        const rounded = new Date(Math.ceil(earliest.getTime() / 60000) * 60000);
        const earliestClock = String(rounded.getHours()).padStart(2, "0") + ":" + String(rounded.getMinutes()).padStart(2, "0");
        availability = availability.flatMap(slot => {
          const slotStart = at(date, slot.start);
          const slotEnd = at(date, slot.end);
          if (rounded >= slotEnd) return [];
          return [{ start: rounded > slotStart ? earliestClock : slot.start, end: slot.end }];
        });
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
    });

    for (const block of result.proposals) {
      proposals.push(block);
      if (block.block_type !== "study") continue;
      const minutes = minutesBetween(new Date(block.starts_at), new Date(block.ends_at));
      if (block.task_id) {
        const task = taskRemainders.find(item => item.id === block.task_id);
        if (task) task.remainingMinutes = Math.max(0, task.remainingMinutes - minutes);
      }
      const topicId = block.exam_topic_id || block.virtual_exam_topic_id;
      if (topicId) {
        const topic = topicRemainders.find(item => item.id === topicId);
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

  const remainingTasks = taskRemainders
    .filter(task => task.remainingMinutes > 0 && !["completed", "cancelled"].includes(task.status))
    .map(task => ({
    id: task.id,
    kind: "task",
    title: task.title,
    remainingMinutes: task.remainingMinutes,
    score: scoreTask({ ...task, actual_minutes: Number(task.estimate_minutes || 0) - task.remainingMinutes }, at(startDate, "00:00")),
  }));
  const remainingTopics = topicRemainders
    .filter(topic => topic.remainingMinutes > 0 && !topic.completed
      && (!topic.exam_starts_at || !Number.isFinite(new Date(topic.exam_starts_at).getTime())
        || dateKeyFromLocal(new Date(topic.exam_starts_at)) >= startDate))
    .map(topic => ({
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
    // Inclusive last planned day, matching the replan's endDate and the
    // apply range (startDate..endDate) the calendar uses.
    endDate: addCalendarDays(startDate, dayCount - 1),
    days: dayCount,
  };
}
