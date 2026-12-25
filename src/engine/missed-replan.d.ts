import type { Lecture, PlannedBlock, ScheduleProposal, Settings } from "../lib/types";
import type { SchedulerExamTopic, SchedulerTask } from "./scheduler";

export type MissedReplanHorizon = "today" | "week";
export interface MissedReplanMove {
  id: string;
  kind: "task" | "exam_topic";
  title: string;
  previous: { starts_at: string; ends_at: string }[];
  next: { starts_at: string; ends_at: string }[];
  plannedMinutes: number;
}
export interface MissedReplanUnscheduled {
  id: string;
  kind: "task" | "exam_topic";
  title: string;
  remainingMinutes: number;
  reason: "not_enough_capacity" | "exam_passed";
  explanation: string;
}
export interface MissedWorkPlan {
  status: "ready" | "nothing_to_replan";
  horizon: MissedReplanHorizon;
  startDate: string;
  endDate: string;
  proposals: ScheduleProposal[];
  newProposals: ScheduleProposal[];
  retainedBlocks: { id: string; title: string; block_type: string; task_id: string | null; starts_at: string; ends_at: string }[];
  movedItems: MissedReplanMove[];
  unscheduled: MissedReplanUnscheduled[];
  missedCount: number;
  retainedCount: number;
  plannedMinutes: number;
  message: string;
}
export function buildMissedWorkPlan(input: {
  now: Date | string;
  horizon?: MissedReplanHorizon;
  tasks: SchedulerTask[];
  examTopics?: SchedulerExamTopic[];
  settings: Settings;
  lectures?: Lecture[];
  existingBlocks?: PlannedBlock[];
}): MissedWorkPlan;
