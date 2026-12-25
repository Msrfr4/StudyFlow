import type { Priority, TaskStatus, ScheduleProposal, Settings, Lecture, PlannedBlock } from "../lib/types";

export interface SchedulerTask {
  id: string;
  title: string;
  priority?: Priority;
  status: TaskStatus;
  estimate_minutes?: number;
  actual_minutes?: number;
  due_at?: string | null;
  category?: string;
  subject_id?: string | null;
}
export interface SchedulerExamTopic {
  id: string;
  title: string;
  exam_id: string;
  exam_title: string;
  exam_starts_at: string;
  subject_id?: string | null;
  estimate_minutes?: number;
  difficulty?: number;
  importance?: number;
  completed?: number | boolean;
  virtual?: boolean;
}
export interface AvailabilitySlot { start: string; end: string }
export interface BusyBlock { starts_at: string; ends_at: string }
export interface ScheduleResult {
  proposals: ScheduleProposal[];
  plannedMinutes: number;
  remainingTasks: { id: string; kind: "task" | "exam_topic"; title: string; remainingMinutes: number; score: number }[];
  remainingTopics: { id: string; kind: "task" | "exam_topic"; title: string; remainingMinutes: number; score: number }[];
  unscheduledMinutes: number;
  sessionCount: number;
}
export function scoreTask(task: SchedulerTask, now?: Date): number;
export function scoreExamTopic(topic: SchedulerExamTopic, exam: { starts_at: string }, now?: Date): number;
export function generateStudyPlan(input: {
  date: string;
  tasks: SchedulerTask[];
  examTopics?: SchedulerExamTopic[];
  availability: AvailabilitySlot[];
  busyBlocks?: BusyBlock[];
  sessionMinutes?: number;
  breakMinutes?: number;
  maxDailyMinutes?: number;
  minSessionMinutes?: number;
  ignoreExpiredDeadlines?: boolean;
  notBefore?: Date | string | null;
}): ScheduleResult;
export function buildAvailability(date: string, settings: Settings, lectures?: Lecture[], existingBlocks?: PlannedBlock[], events?: BusyBlock[]): { availability: AvailabilitySlot[]; busyBlocks: BusyBlock[] };

export interface WeeklyDailySummary {
  date: string;
  plannedMinutes: number;
  sessionCount: number;
  unscheduledMinutes: number;
}
export interface WeeklyScheduleResult {
  proposals: ScheduleProposal[];
  dailySummaries: WeeklyDailySummary[];
  plannedMinutes: number;
  sessionCount: number;
  remainingTasks: { id: string; kind: "task" | "exam_topic"; title: string; remainingMinutes: number; score: number }[];
  unscheduledMinutes: number;
  startDate: string;
  endDate: string;
  days: number;
}
export function generateStudyWeek(input: {
  startDate: string;
  days?: number;
  tasks: SchedulerTask[];
  examTopics?: SchedulerExamTopic[];
  settings: Settings;
  lectures?: Lecture[];
  existingBlocks?: PlannedBlock[];
  notBefore?: Date | string | null;
  ignoreExpiredDeadlines?: boolean;
}): WeeklyScheduleResult;
