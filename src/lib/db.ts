import Database from "@tauri-apps/plugin-sql";
import { invoke } from "@tauri-apps/api/core";
import { prepareWorkspaceBackupForRestore, WORKSPACE_BACKUP_TABLES } from "../engine/backup-compat.js";
import { fillDailyTotals, localMidnightISO, sevenDayWindow } from "../engine/focus-stats.js";
import { sanitizeAvatar } from "../engine/profile-avatar.js";
import type { BrainDumpItem, Exam, ExamTopic, FocusSession, Habit, Lecture, PlannedBlock, ScheduleProposal, Settings, Subject, Subtask, Task, StudyDayEvidence, StudyDayMarker } from "./types";

let connection: Promise<Database> | null = null;

// Close -> Rust -> reopen operations (saveFocusSession, applyGeneratedBlocks,
// restoreWorkspace) and backup export share one FIFO queue. Without it, two
// concurrent calls could interleave: one closes the plugin-sql connection
// while the other is mid-invoke, or a second call grabs the reopened
// connection and has it closed under it. Concurrent callers simply wait
// their turn; a failed operation never poisons the queue.
let exclusiveQueue: Promise<unknown> = Promise.resolve();
function runExclusive<T>(operation: () => Promise<T>): Promise<T> {
  const run = exclusiveQueue.then(operation, operation);
  exclusiveQueue = run.then(() => undefined, () => undefined);
  return run;
}
const id = () => crypto.randomUUID();
const today = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };

export async function database(): Promise<Database> {
  if (!connection) {
    const loading = Database.load("sqlite:studyflow.db");
    connection = loading;
    // A failed load must not poison every later call with the same
    // rejected promise: clear the cache so the next call retries.
    loading.catch(() => { if (connection === loading) connection = null; });
  }
  return connection;
}

// Close the plugin-sql connection before a Rust command owns the file.
// The cache is cleared even when close() itself fails, so later calls
// reopen instead of reusing a half-closed connection forever.
async function closeDatabaseConnection(): Promise<void> {
  const db = await database();
  try { await db.close(); } finally { connection = null; }
}

// Numeric fields arriving from forms/imports are untrusted: NaN or a
// fraction must never reach SQLite (bind errors, CHECK failures, or
// fractional minutes the scheduler then has to guess at).
const wholeMinutes = (value: number | undefined, fallback: number): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : fallback;
};
const rating = (value: number | undefined): number => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(5, Math.max(1, Math.round(number))) : 3;
};

export async function initializeDatabase(): Promise<void> {
  const db = await database();
  await db.execute("PRAGMA foreign_keys = ON");
  await db.execute("PRAGMA busy_timeout = 5000");
  const rows = await db.select<{ value: string }[]>("SELECT value FROM settings WHERE key = 'onboarding_complete'");
  if (!rows.length) {
    // Self-heal instead of bricking: the settings table exists (the SELECT
    // above worked), so a missing row means a restore/backup predating the
    // key. Seed the migration default; a genuinely broken schema still
    // fails on the SELECT/INSERT above.
    await db.execute("INSERT OR IGNORE INTO settings(key,value) VALUES('onboarding_complete','false')");
  }
}

export async function listSubjects(includeArchived = false): Promise<Subject[]> {
  const db = await database();
  return db.select<Subject[]>(`SELECT * FROM subjects ${includeArchived ? "" : "WHERE archived = 0"} ORDER BY name COLLATE NOCASE`);
}

export async function saveSubject(input: Partial<Subject> & Pick<Subject, "name">): Promise<void> {
  const db = await database(); const subjectId = input.id || id();
  await db.execute(`INSERT INTO subjects(id,name,code,color,instructor,semester,description,archived,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,code=excluded.code,color=excluded.color,
    instructor=excluded.instructor,semester=excluded.semester,description=excluded.description,
    archived=excluded.archived,updated_at=CURRENT_TIMESTAMP`, [subjectId,input.name,input.code||"",input.color||"#72b6a2",input.instructor||"",input.semester||"",input.description||"",input.archived||0]);
}

export async function deleteSubject(subjectId: string): Promise<void> {
  const db = await database(); await db.execute("DELETE FROM subjects WHERE id = $1", [subjectId]);
}

export async function listTasks(): Promise<Task[]> {
  const db = await database();
  return db.select<Task[]>(`SELECT t.*, s.name AS subject_name, s.color AS subject_color,
    rp.note AS resume_point, rp.updated_at AS resume_updated_at
    FROM tasks t LEFT JOIN subjects s ON s.id=t.subject_id
    LEFT JOIN task_resume_points rp ON rp.task_id=t.id
    ORDER BY CASE t.status WHEN 'completed' THEN 2 WHEN 'cancelled' THEN 3 ELSE 0 END,
    CASE t.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
    CASE WHEN t.due_at IS NULL THEN 1 ELSE 0 END, t.due_at ASC, t.created_at DESC`);
}

export async function saveTask(input: Partial<Task> & Pick<Task, "title">): Promise<string> {
  const db = await database(); const taskId = input.id || id();
  await db.execute(`INSERT INTO tasks(id,title,description,subject_id,category,priority,status,due_at,start_at,estimate_minutes,actual_minutes,locked,notes,completed_at,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CURRENT_TIMESTAMP)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,subject_id=excluded.subject_id,
    category=excluded.category,priority=excluded.priority,status=excluded.status,due_at=excluded.due_at,
    start_at=excluded.start_at,estimate_minutes=excluded.estimate_minutes,actual_minutes=excluded.actual_minutes,
    locked=excluded.locked,notes=excluded.notes,completed_at=excluded.completed_at,updated_at=CURRENT_TIMESTAMP`,
    [taskId,input.title,input.description||"",input.subject_id||null,input.category||"Study",input.priority||"medium",input.status||"not_started",input.due_at||null,input.start_at||null,wholeMinutes(input.estimate_minutes,45),wholeMinutes(input.actual_minutes,0),input.locked?1:0,input.notes||"",input.status==="completed"?(input.completed_at||new Date().toISOString()):null]);
  return taskId;
}

export async function saveResumePoint(taskId: string, note: string): Promise<void> {
  const db = await database();
  const normalized = String(note || "").trim();
  if (!normalized) {
    await db.execute("DELETE FROM task_resume_points WHERE task_id = $1", [taskId]);
    return;
  }
  if (normalized.length > 1000) throw new Error("Resume Point must be 1,000 characters or fewer.");
  await db.execute(
    "INSERT INTO task_resume_points(task_id,note,updated_at) VALUES($1,$2,CURRENT_TIMESTAMP) ON CONFLICT(task_id) DO UPDATE SET note=excluded.note,updated_at=CURRENT_TIMESTAMP",
    [taskId, normalized],
  );
}

export async function listBrainDumpItems(): Promise<BrainDumpItem[]> {
  const db = await database();
  return db.select<BrainDumpItem[]>(
    "SELECT * FROM brain_dump_items WHERE state = 'open' ORDER BY created_at DESC",
  );
}

export async function saveBrainDumpItem(content: string): Promise<string> {
  const normalized = String(content || "").trim();
  if (!normalized) throw new Error("Write a thought before saving it.");
  if (normalized.length > 2000) throw new Error("Brain Dump entries must be 2,000 characters or fewer.");
  const db = await database();
  const itemId = id();
  await db.execute(
    "INSERT INTO brain_dump_items(id,content,state) VALUES($1,$2,'open')",
    [itemId, normalized],
  );
  return itemId;
}

export async function resolveBrainDumpItem(itemId: string): Promise<void> {
  const db = await database();
  await db.execute(
    "UPDATE brain_dump_items SET state='resolved',updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND state='open'",
    [itemId],
  );
}

export async function convertBrainDumpItemToTask(itemId: string): Promise<string> {
  const db = await database();
  const rows = await db.select<BrainDumpItem[]>(
    "SELECT * FROM brain_dump_items WHERE id=$1",
    [itemId],
  );
  const item = rows[0];
  if (!item) throw new Error("This Brain Dump item no longer exists.");
  if (item.state === "resolved") throw new Error("This Brain Dump item has already been resolved.");
  if (item.state === "converted" && item.created_task_id) return item.created_task_id;

  // A stable task ID makes retries idempotent if the app closes between the task save and item update.
  const taskId = item.created_task_id || `brain-dump-${item.id}`;
  // Never overwrite the task on a retry: it may already exist (created by
  // an earlier attempt whose item update was lost) and carry user edits
  // and recorded actual_minutes that saveTask would reset.
  const existing = await db.select<{ id: string }[]>("SELECT id FROM tasks WHERE id=$1", [taskId]);
  if (!existing.length) {
    await saveTask({ id: taskId, title: item.content, description: "Captured from Brain Dump" });
  }
  const updated = await db.execute(
    "UPDATE brain_dump_items SET state='converted',created_task_id=$1,updated_at=CURRENT_TIMESTAMP WHERE id=$2 AND (state='open' OR (state='converted' AND created_task_id IS NULL))",
    [taskId, itemId],
  );
  if (!updated.rowsAffected) {
    // The item was resolved/converted by someone else while we worked;
    // the task exists under the stable id either way, so report honestly
    // instead of pretending this call converted it.
    const current = await db.select<BrainDumpItem[]>("SELECT * FROM brain_dump_items WHERE id=$1", [itemId]);
    if (current[0]?.state === "converted" && current[0].created_task_id) return current[0].created_task_id;
    throw new Error("This Brain Dump item changed while it was being converted.");
  }
  return taskId;
}

export async function setTaskStatus(taskId: string, status: Task["status"]): Promise<void> {
  const db = await database(); await db.execute("UPDATE tasks SET status=$1, completed_at=$2, updated_at=CURRENT_TIMESTAMP WHERE id=$3", [status,status==="completed"?new Date().toISOString():null,taskId]);
}
export async function deleteTask(taskId: string): Promise<void> { const db=await database(); await db.execute("DELETE FROM tasks WHERE id=$1",[taskId]); }
export async function listSubtasks(): Promise<Subtask[]> { const db=await database(); return db.select<Subtask[]>("SELECT * FROM subtasks ORDER BY sort_order,created_at"); }
export async function saveSubtask(taskId:string,title:string):Promise<void> {
  const normalized=String(title||"").trim();
  if(!normalized)throw new Error("Write a step before saving it.");
  const db=await database();
  const row=await db.select<{count:number}[]>("SELECT COUNT(*) AS count FROM subtasks WHERE task_id=$1",[taskId]);
  await db.execute("INSERT INTO subtasks(id,task_id,title,sort_order) VALUES($1,$2,$3,$4)",[id(),taskId,normalized,row[0]?.count||0]);
}
export async function toggleSubtask(subtaskId:string,completed:boolean):Promise<void> { const db=await database(); await db.execute("UPDATE subtasks SET completed=$1 WHERE id=$2",[completed?1:0,subtaskId]); }
export async function deleteSubtask(subtaskId:string):Promise<void> { const db=await database(); await db.execute("DELETE FROM subtasks WHERE id=$1",[subtaskId]); }

export async function listExams(): Promise<Exam[]> {
  const db=await database(); return db.select<Exam[]>(`SELECT e.*,s.name AS subject_name,s.color AS subject_color FROM exams e LEFT JOIN subjects s ON s.id=e.subject_id ORDER BY e.starts_at ASC`);
}
export async function saveExam(input: Partial<Exam> & Pick<Exam,"title"|"starts_at">): Promise<string> {
  const db=await database(); const examId=input.id||id();
  await db.execute(`INSERT INTO exams(id,subject_id,title,starts_at,difficulty,importance,preparation_minutes,notes,updated_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_TIMESTAMP) ON CONFLICT(id) DO UPDATE SET subject_id=excluded.subject_id,title=excluded.title,
    starts_at=excluded.starts_at,difficulty=excluded.difficulty,importance=excluded.importance,preparation_minutes=excluded.preparation_minutes,notes=excluded.notes,updated_at=CURRENT_TIMESTAMP`,
    [examId,input.subject_id||null,input.title,input.starts_at,rating(input.difficulty),rating(input.importance),wholeMinutes(input.preparation_minutes,300),input.notes||""]);
  return examId;
}
export async function listExamTopics(examId: string): Promise<ExamTopic[]> { const db=await database(); return db.select<ExamTopic[]>("SELECT * FROM exam_topics WHERE exam_id=$1 ORDER BY title",[examId]); }
export async function saveExamTopic(input: Partial<ExamTopic> & Pick<ExamTopic,"exam_id"|"title">): Promise<void> {
  const db=await database(); await db.execute(`INSERT INTO exam_topics(id,exam_id,title,estimate_minutes,difficulty,importance,completed,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT(id) DO UPDATE SET exam_id=excluded.exam_id,title=excluded.title,estimate_minutes=excluded.estimate_minutes,difficulty=excluded.difficulty,importance=excluded.importance,completed=excluded.completed,notes=excluded.notes`,
    [input.id||id(),input.exam_id,input.title,wholeMinutes(input.estimate_minutes,45),rating(input.difficulty),rating(input.importance),input.completed?1:0,input.notes||""]);
}
export async function toggleExamTopic(topicId:string, completed:boolean):Promise<void>{const db=await database();await db.execute("UPDATE exam_topics SET completed=$1 WHERE id=$2",[completed?1:0,topicId]);}

export async function listLectures(): Promise<Lecture[]> { const db=await database(); return db.select<Lecture[]>(`SELECT l.*,s.name AS subject_name,s.color AS subject_color FROM lectures l JOIN subjects s ON s.id=l.subject_id ORDER BY weekday,start_time`); }
export async function saveLecture(input: Partial<Lecture> & Pick<Lecture,"subject_id"|"weekday"|"start_time"|"end_time">):Promise<void>{
  const db=await database();await db.execute(`INSERT INTO lectures(id,subject_id,title,weekday,start_time,end_time,location,cycle) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
  ON CONFLICT(id) DO UPDATE SET subject_id=excluded.subject_id,title=excluded.title,weekday=excluded.weekday,start_time=excluded.start_time,end_time=excluded.end_time,location=excluded.location,cycle=excluded.cycle`,
  [input.id||id(),input.subject_id,input.title||"Lecture",Number.isFinite(Number(input.weekday))?Math.min(6,Math.max(0,Math.round(Number(input.weekday)))):1,input.start_time,input.end_time,input.location||"",input.cycle||"every_week"]);
}
export async function deleteLecture(lectureId:string):Promise<void>{const db=await database();await db.execute("DELETE FROM lectures WHERE id=$1",[lectureId]);}

export async function listBlocks(from?:string,to?:string):Promise<PlannedBlock[]>{
  const db=await database();
  if(from&&to) return db.select<PlannedBlock[]>(`SELECT b.*,s.name AS subject_name,s.color AS subject_color FROM planned_blocks b LEFT JOIN subjects s ON s.id=b.subject_id WHERE b.starts_at < $1 AND b.ends_at > $2 ORDER BY b.starts_at`,[to,from]);
  // No row cap: the planner/replan treat this as the full block list, so
  // a LIMIT silently dropped busy/missed blocks once enough future or
  // historical blocks existed and proposals overlapped them.
  return db.select<PlannedBlock[]>(`SELECT b.*,s.name AS subject_name,s.color AS subject_color FROM planned_blocks b LEFT JOIN subjects s ON s.id=b.subject_id ORDER BY b.starts_at DESC`);
}
export async function saveBlock(input: Partial<PlannedBlock> & Pick<PlannedBlock,"title"|"starts_at"|"ends_at">):Promise<void>{
  const db=await database();await db.execute(`INSERT INTO planned_blocks(id,title,block_type,task_id,exam_topic_id,subject_id,starts_at,ends_at,status,locked,source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
  ON CONFLICT(id) DO UPDATE SET title=excluded.title,block_type=excluded.block_type,task_id=excluded.task_id,exam_topic_id=excluded.exam_topic_id,subject_id=excluded.subject_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,status=excluded.status,locked=excluded.locked,source=excluded.source`,
  [input.id||id(),input.title,input.block_type||"study",input.task_id||null,input.exam_topic_id||null,input.subject_id||null,input.starts_at,input.ends_at,input.status||"planned",input.locked||0,input.source||"manual"]);
}
export function applyGeneratedBlocks(startDate:string, endDate:string, proposals:ScheduleProposal[], replaceBlockIds?:string[]):Promise<void>{
  return runExclusive(async()=>{
    try{await closeDatabaseConnection();}
    catch(error){await initializeDatabase().catch(()=>{});throw error;}
    try{await invoke("apply_generated_plan",{startDate,endDate,proposals,replaceBlockIds:replaceBlockIds??null});}
    finally{await initializeDatabase();}
  });
}

export async function deleteBlock(blockId:string):Promise<void>{const db=await database();await db.execute("DELETE FROM planned_blocks WHERE id=$1 AND locked=0",[blockId]);}

export async function listHabits():Promise<Habit[]>{const db=await database();return db.select<Habit[]>(`SELECT h.*,COALESCE((SELECT completed FROM habit_logs l WHERE l.habit_id=h.id AND l.log_date=$1),0) AS completed_today FROM habits h WHERE active=1 ORDER BY title`,[today()]);}
export async function saveHabit(input:Partial<Habit>&Pick<Habit,"title">):Promise<void>{const db=await database();await db.execute(`INSERT INTO habits(id,title,frequency,target_per_week,active) VALUES($1,$2,$3,$4,1) ON CONFLICT(id) DO UPDATE SET title=excluded.title,frequency=excluded.frequency,target_per_week=excluded.target_per_week`,[input.id||id(),input.title,input.frequency||"daily",wholeMinutes(input.target_per_week,7)]);}
export async function toggleHabit(habitId:string,completed:boolean):Promise<void>{const db=await database();if(completed){await db.execute("INSERT INTO habit_logs(id,habit_id,log_date,completed) VALUES($1,$2,$3,1) ON CONFLICT(habit_id,log_date) DO UPDATE SET completed=1",[id(),habitId,today()]);}else{await db.execute("DELETE FROM habit_logs WHERE habit_id=$1 AND log_date=$2",[habitId,today()]);}}

export async function listFocusSessions():Promise<FocusSession[]>{const db=await database();return db.select<FocusSession[]>(`SELECT f.*,t.title AS task_title,s.name AS subject_name FROM focus_sessions f LEFT JOIN tasks t ON t.id=f.task_id LEFT JOIN subjects s ON s.id=f.subject_id ORDER BY f.started_at DESC LIMIT 100`);}
// Saving is delegated to the Rust `save_focus_session` command, which
// inserts the session and increments the task's actual_minutes in one
// transaction, idempotently by session id (INSERT OR IGNORE): a retry with
// the same id returns false and does not double-count. Callers that may
// retry should supply a stable input.id; one is generated when absent.
// Like applyGeneratedBlocks/restoreWorkspace, the plugin-sql connection is
// closed first so Rust owns the database file, then reopened afterwards —
// including when the command fails, so later calls are not left broken.
export function saveFocusSession(input:Partial<FocusSession>&Pick<FocusSession,"started_at"|"elapsed_seconds">):Promise<boolean>{
  return runExclusive(()=>saveFocusSessionExclusive(input));
}
async function saveFocusSessionExclusive(input:Partial<FocusSession>&Pick<FocusSession,"started_at"|"elapsed_seconds">):Promise<boolean>{
  if(!Number.isFinite(input.elapsed_seconds)||input.elapsed_seconds<0)throw new Error("Focus session elapsed time must be a non-negative number of seconds.");
  const sessionId=input.id||id();
  try{await closeDatabaseConnection();}
  catch(error){await initializeDatabase().catch(()=>{});throw error;}
  let inserted:boolean;
  try{
    inserted=await invoke<boolean>("save_focus_session",{
      id:sessionId,
      taskId:input.task_id||null,
      subjectId:input.subject_id||null,
      mode:input.mode||"pomodoro",
      targetMinutes:wholeMinutes(input.target_minutes,25),
      startedAt:input.started_at,
      endedAt:input.ended_at||new Date().toISOString(),
      // Rust takes i64 seconds; a fractional value would fail to
      // deserialize and lose the session instead of saving it.
      elapsedSeconds:Math.floor(input.elapsed_seconds),
      status:input.status||"completed",
      notes:input.notes||"",
    });
  }catch(error){
    // Reopen even on failure; keep the original error if reopening also fails.
    await initializeDatabase().catch(()=>{});
    throw error;
  }
  await initializeDatabase();
  return inserted;
}

export async function getSettings():Promise<Settings>{const db=await database();const rows=await db.select<{key:string,value:string}[]>("SELECT key,value FROM settings");const values=Object.fromEntries(rows.map(r=>[r.key,r.value]));
  // Defensive parse: a corrupt/hand-edited settings value must degrade to
  // the migration default, never throw (available_days) or propagate NaN
  // into the scheduler. Backup restore sanitizes the same keys up front.
  const minutes=(value:string|undefined,fallback:number)=>{const n=Number(value);return Number.isInteger(n)&&n>0&&n<=24*60?n:fallback;};
  let availableDays=[1,2,3,4,5,6];
  try{const parsed=JSON.parse(values.available_days||"null");if(Array.isArray(parsed)&&parsed.every(d=>Number.isInteger(d)&&d>=0&&d<=6))availableDays=[...new Set(parsed)].sort((a,b)=>a-b);}catch{/* keep default */}
  const clock=(value:string|undefined,fallback:string)=>value&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value)?value:fallback;
  let availabilityStart=clock(values.availability_start,"16:00");
  let availabilityEnd=clock(values.availability_end,"22:00");
  // A window with start >= end gives the planner no usable time; fall
  // back to the default pair rather than silently planning nothing.
  if(!(availabilityStart<availabilityEnd)){availabilityStart="16:00";availabilityEnd="22:00";}
  return {
  theme:(["deep-tide","vampire","fjord","paper","glacier","charcoal","ink","sage","espresso","obsidian","carbon","storm","dark","light"].includes(values.theme||"")?values.theme:"deep-tide"),daily_goal_minutes:minutes(values.daily_goal_minutes,180),preferred_session_minutes:minutes(values.preferred_session_minutes,45),short_break_minutes:minutes(values.short_break_minutes,10),long_break_minutes:minutes(values.long_break_minutes,20),available_days:availableDays,availability_start:availabilityStart,availability_end:availabilityEnd,display_name:(values.display_name||"").replace(/\s+/g," ").trim().slice(0,60),profile_avatar:sanitizeAvatar(values.profile_avatar)
};}
export async function setSetting(key:string,value:string):Promise<void>{const db=await database();await db.execute("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,CURRENT_TIMESTAMP) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP",[key,value]);}

export async function createDemoData():Promise<void>{
  const existing=await listSubjects();if(existing.length)return;
  const samples=[{name:"Computer Networks",code:"CNET",color:"#79b8a5",semester:"Current semester"},{name:"Artificial Intelligence",code:"AI",color:"#8f8bd8",semester:"Current semester"},{name:"Image Processing",code:"IP",color:"#d5a36b",semester:"Current semester"}];
  for(const s of samples) await saveSubject(s);
  const subjects=await listSubjects();
  await saveTask({title:"Review Ethernet and switching concepts",subject_id:subjects[0].id,priority:"high",estimate_minutes:60,due_at:new Date(Date.now()+86400000*2).toISOString(),category:"Revision"});
  await saveTask({title:"Prepare image classification presentation",subject_id:subjects[2].id,priority:"critical",estimate_minutes:90,due_at:new Date(Date.now()+86400000).toISOString(),category:"Assignment"});
  await saveTask({title:"Read search algorithms notes",subject_id:subjects[1].id,priority:"medium",estimate_minutes:45,category:"Study"});
  await saveHabit({title:"Review yesterday's material",frequency:"daily",target_per_week:6});
  await saveHabit({title:"Practice questions",frequency:"weekly",target_per_week:4});
}

export async function getStudyRhythmData():Promise<{studyDays:StudyDayEvidence[];markers:StudyDayMarker[]}>{
  const db=await database();
  const [studyDays,markers]=await Promise.all([
    db.select<StudyDayEvidence[]>(`SELECT date(started_at,'localtime') AS date,COALESCE(SUM(elapsed_seconds),0) AS seconds FROM focus_sessions WHERE status='completed' AND mode IN ('pomodoro','deep','flowtime') AND elapsed_seconds>0 GROUP BY date(started_at,'localtime') ORDER BY date`),
    db.select<StudyDayMarker[]>("SELECT date,day_type,note,created_at,updated_at FROM study_day_markers ORDER BY date DESC"),
  ]);
  return {studyDays,markers};
}

function isValidStudyDayDate(value:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(value+"T12:00:00");
  return Number.isFinite(date.getTime())&&`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`===value;
}

export async function saveStudyDayMarker(date:string,dayType:StudyDayMarker["day_type"],note=""):Promise<void>{
  if(!isValidStudyDayDate(date))throw new Error("Choose a valid calendar date.");
  if(!["rest","exception"].includes(dayType))throw new Error("Choose Planned Rest or Exception Day.");
  const safeNote=String(note||"").trim();
  if(safeNote.length>500)throw new Error("The note must be 500 characters or fewer.");
  const db=await database();
  await db.execute(`INSERT INTO study_day_markers(date,day_type,note) VALUES($1,$2,$3)
    ON CONFLICT(date) DO UPDATE SET day_type=excluded.day_type,note=excluded.note,updated_at=CURRENT_TIMESTAMP`,
    [date,dayType,safeNote]);
}

export async function deleteStudyDayMarker(date:string):Promise<void>{
  if(!isValidStudyDayDate(date))throw new Error("Choose a valid calendar date.");
  const db=await database();
  await db.execute("DELETE FROM study_day_markers WHERE date=$1",[date]);
}

// All focus statistics count only completed study sessions (pomodoro/deep/
// flowtime, never breaks) with positive elapsed time — the same predicate
// getStudyRhythmData uses — so totals, today, by-subject, and daily agree.
// "Today" and the seven-day window are local calendar days: bounds are
// local midnights converted to ISO instants and compared against the ISO
// started_at with an exclusive upper bound, so a session exactly at local
// midnight belongs to the day starting then, never to both days.
export interface SubjectAnalyticsRow{subjectId:string|null;name:string;color:string;seconds:number;sessions:number;lastStudiedAt:string|null}
export async function getAnalytics():Promise<{totalSeconds:number;todaySeconds:number;todaySessionCount:number;totalSessions:number;completedTasks:number;totalTasks:number;bySubject:SubjectAnalyticsRow[];bySubjectWeek:SubjectAnalyticsRow[];daily:{day:string;seconds:number;sessions:number}[];daily84:{day:string;seconds:number;sessions:number}[];hourly:{hour:number;seconds:number;sessions:number}[];longestSession:{seconds:number;day:string|null}}>{
  const db=await database();
  const now=new Date();
  const todayStart=localMidnightISO(now,0);
  const tomorrowStart=localMidnightISO(now,1);
  const week=sevenDayWindow(now);
  const totals=await db.select<{seconds:number;sessions:number}[]>("SELECT COALESCE(SUM(elapsed_seconds),0) AS seconds,COUNT(*) AS sessions FROM focus_sessions WHERE status='completed' AND mode IN ('pomodoro','deep','flowtime') AND elapsed_seconds>0");
  const todayTotals=await db.select<{seconds:number;sessions:number}[]>("SELECT COALESCE(SUM(elapsed_seconds),0) AS seconds,COUNT(*) AS sessions FROM focus_sessions WHERE status='completed' AND mode IN ('pomodoro','deep','flowtime') AND elapsed_seconds>0 AND started_at >= $1 AND started_at < $2",[todayStart,tomorrowStart]);
  const taskCounts=await db.select<{completed:number;total:number}[]>("SELECT SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed,SUM(CASE WHEN status!='cancelled' THEN 1 ELSE 0 END) AS total FROM tasks");
  const subjectSelect=`SELECT f.subject_id AS subjectId,COALESCE(s.name,'Unassigned') AS name,COALESCE(s.color,'#7f8b97') AS color,COALESCE(SUM(f.elapsed_seconds),0) AS seconds,COUNT(*) AS sessions,MAX(f.started_at) AS lastStudiedAt FROM focus_sessions f LEFT JOIN subjects s ON s.id=f.subject_id WHERE f.status='completed' AND f.mode IN ('pomodoro','deep','flowtime') AND f.elapsed_seconds>0`;
  const bySubject=await db.select<SubjectAnalyticsRow[]>(`${subjectSelect} GROUP BY f.subject_id ORDER BY seconds DESC`);
  const bySubjectWeek=await db.select<SubjectAnalyticsRow[]>(`${subjectSelect} AND f.started_at >= $1 AND f.started_at < $2 GROUP BY f.subject_id ORDER BY seconds DESC`,[week.startISO,week.endISO]);
  const dailyRows=await db.select<{day:string;seconds:number;sessions:number}[]>(`SELECT date(started_at,'localtime') AS day, SUM(elapsed_seconds) AS seconds, COUNT(*) AS sessions FROM focus_sessions WHERE status='completed' AND mode IN ('pomodoro','deep','flowtime') AND elapsed_seconds>0 AND started_at >= $1 AND started_at < $2 GROUP BY date(started_at,'localtime') ORDER BY day`,[week.startISO,week.endISO]);
  const daily=fillDailyTotals(dailyRows,week.days).map(row=>({...row,sessions:dailyRows.find(item=>item.day===row.day)?.sessions||0}));
  // Wider aggregates for smart insights: 12-week heatmap/weekly comparison,
  // local-hour buckets, longest session. Same completed-study predicate.
  const heatStart=localMidnightISO(now,-90);
  const daily84=await db.select<{day:string;seconds:number;sessions:number}[]>(`SELECT date(started_at,'localtime') AS day, SUM(elapsed_seconds) AS seconds, COUNT(*) AS sessions FROM focus_sessions WHERE status='completed' AND mode IN ('pomodoro','deep','flowtime') AND elapsed_seconds>0 AND started_at >= $1 AND started_at < $2 GROUP BY date(started_at,'localtime') ORDER BY day`,[heatStart,tomorrowStart]);
  const hourly=await db.select<{hour:number;seconds:number;sessions:number}[]>(`SELECT CAST(strftime('%H',started_at,'localtime') AS INTEGER) AS hour, SUM(elapsed_seconds) AS seconds, COUNT(*) AS sessions FROM focus_sessions WHERE status='completed' AND mode IN ('pomodoro','deep','flowtime') AND elapsed_seconds>0 GROUP BY hour ORDER BY hour`);
  const longestRows=await db.select<{seconds:number;day:string|null}[]>(`SELECT elapsed_seconds AS seconds, date(started_at,'localtime') AS day FROM focus_sessions WHERE status='completed' AND mode IN ('pomodoro','deep','flowtime') AND elapsed_seconds>0 ORDER BY elapsed_seconds DESC LIMIT 1`);
  return {totalSeconds:totals[0]?.seconds||0,todaySeconds:todayTotals[0]?.seconds||0,todaySessionCount:todayTotals[0]?.sessions||0,totalSessions:totals[0]?.sessions||0,completedTasks:taskCounts[0]?.completed||0,totalTasks:taskCounts[0]?.total||0,bySubject,bySubjectWeek,daily,daily84,hourly,longestSession:longestRows[0]||{seconds:0,day:null}};
}



export function exportWorkspace(): Promise<Record<string, unknown>> {
  // Snapshot consistency: export runs on the same exclusive queue as
  // restore/apply/save, so it can never read a half-restored workspace or
  // have its connection closed mid-export. (plugin-sql does not guarantee
  // one connection across execute() calls, so a BEGIN/COMMIT read
  // transaction here could silently span connections; the queue is the
  // honest guard. Ordinary single-row writes from the UI may still land
  // between table reads — each table is internally consistent.)
  return runExclusive(async () => {
    const db = await database();
    const tables: Record<string, unknown[]> = {};
    for (const table of WORKSPACE_BACKUP_TABLES) tables[table] = await db.select<unknown[]>(`SELECT * FROM ${table}`);
    return { application: "StudyFlow", formatVersion: 1, exportedAt: new Date().toISOString(), tables };
  });
}

export function restoreWorkspace(backup: unknown): Promise<void> {
  // Semantic validation/sanitization happens before the queue and before
  // any database write: a corrupt backup is rejected (or its settings
  // safely defaulted) without touching the current workspace.
  const compatibleBackup = prepareWorkspaceBackupForRestore(backup);
  return runExclusive(async () => {
    try {
      await closeDatabaseConnection();
    } catch (error) {
      await initializeDatabase().catch(() => {});
      throw error;
    }
    let restoreError: unknown = null;
    try {
      await invoke("restore_backup", { backupJson: JSON.stringify(compatibleBackup) });
    } catch (error) {
      restoreError = error;
    }
    // Reopen either way. If the restore committed, a reopen hiccup must
    // not be reported as "restore failed" (the data IS restored); surface
    // it as its own message so the caller can refresh/retry honestly.
    try {
      await initializeDatabase();
    } catch (reopenError) {
      if (restoreError) throw restoreError;
      throw new Error(`Your backup was restored, but StudyFlow could not reopen its database. Restart the app to continue. (${reopenError instanceof Error ? reopenError.message : String(reopenError)})`);
    }
    if (restoreError) throw restoreError;
  });
}
