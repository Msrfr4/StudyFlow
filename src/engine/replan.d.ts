import type { Lecture, PlannedBlock, ScheduleProposal, Settings, Task } from "../lib/types";
import type { SchedulerExamTopic } from "./scheduler";

export interface MissedWorkItem {
  id: string;
  kind: "task" | "exam_topic";
  title: string;
  reason: string;
}
export interface MissedWorkChange {
  id: string;
  title: string;
  status: "retained" | "moved" | "not_placed";
  fromStart: string;
  fromEnd: string;
  toStart: string | null;
  toEnd: string | null;
}
export interface MissedWorkReplan {
  status: "ready" | "nothing_to_replan";
  startDate: string;
  endDate: string;
  days: number;
  missedWork: MissedWorkItem[];
  changes: MissedWorkChange[];
  newlyScheduled: (MissedWorkItem & { startsAt: string; endsAt: string })[];
  unscheduledWork: { id: string; kind: "task" | "exam_topic"; title: string; remainingMinutes: number; score: number }[];
  proposals: ScheduleProposal[];
  replaceBlockIds: string[];
  plannedMinutes: number;
  sessionCount: number;
  movedCount: number;
  retainedCount: number;
}
export function buildMissedWorkReplan(input: {
  now?: Date | string;
  horizonDays?: 1 | 7;
  tasks: Task[];
  examTopics?: SchedulerExamTopic[];
  settings: Settings;
  lectures?: Lecture[];
  existingBlocks?: PlannedBlock[];
}): MissedWorkReplan;
