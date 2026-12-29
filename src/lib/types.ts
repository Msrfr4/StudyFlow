export type Priority = "critical" | "high" | "medium" | "low";
export type TaskStatus = "not_started" | "in_progress" | "completed" | "cancelled";

export interface Subject {
  id: string; name: string; code: string; color: string; instructor: string;
  semester: string; description: string; archived: number;
}
export interface Subtask { id: string; task_id: string; title: string; completed: number; sort_order: number; created_at: string }
export interface Task {
  id: string; title: string; description: string; subject_id: string | null;
  subject_name?: string; subject_color?: string; category: string; priority: Priority;
  status: TaskStatus; due_at: string | null; start_at: string | null;
  estimate_minutes: number; actual_minutes: number; locked: number; notes: string;
  created_at: string; completed_at: string | null;
  resume_point?: string; resume_updated_at?: string | null;
}
export interface BrainDumpItem {
  id: string; content: string; state: "open" | "resolved" | "converted";
  created_task_id: string | null; created_at: string; updated_at: string;
}
export interface Exam {
  id: string; subject_id: string | null; subject_name?: string; subject_color?: string;
  title: string; starts_at: string; difficulty: number; importance: number;
  preparation_minutes: number; notes: string;
}
export interface ExamTopic {
  id: string; exam_id: string; title: string; estimate_minutes: number;
  difficulty: number; importance: number; completed: number; notes: string;
}
export interface Lecture {
  id: string; subject_id: string; subject_name?: string; subject_color?: string;
  title: string; weekday: number; start_time: string; end_time: string;
  location: string; cycle: string;
}
export interface PlannedBlock {
  id: string; title: string; block_type: "study" | "break" | "lecture" | "personal";
  task_id: string | null; exam_topic_id?: string | null; subject_id: string | null; subject_name?: string;
  subject_color?: string; starts_at: string; ends_at: string; status: string;
  locked: number; source: string;
}
export interface FocusSession {
  id: string; task_id: string | null; subject_id: string | null;
  task_title?: string; subject_name?: string; mode: string; target_minutes: number;
  started_at: string; ended_at: string | null; elapsed_seconds: number; status: string; notes: string;
}
export interface Habit {
  id: string; title: string; frequency: string; target_per_week: number;
  active: number; completed_today: number;
}
export interface Settings {
  theme: string; daily_goal_minutes: number;
  preferred_session_minutes: number; short_break_minutes: number;
  long_break_minutes: number; available_days: number[];
  availability_start: string; availability_end: string;
  display_name: string;
  profile_avatar: string;
}
export interface ScheduleProposal {
  id: string; title: string; block_type: "study" | "break";
  task_id: string | null; exam_topic_id?: string | null; virtual_exam_topic_id?: string | null; subject_id: string | null; starts_at: string;
  ends_at: string; locked: number; source: "generated";
}

export interface StudyDayMarker {
  date: string;
  day_type: "rest" | "exception";
  note: string;
  created_at?: string;
  updated_at?: string;
}
export interface StudyDayEvidence { date: string; seconds: number }
