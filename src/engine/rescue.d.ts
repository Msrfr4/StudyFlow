import type { Task } from "../lib/types";

export type RescueEnergyLevel = "high" | "medium" | "low";

export interface RescueAction {
  task: Task;
  durationMinutes: number;
  remainingMinutes: number;
  isUrgent: boolean;
  fitLabel: string;
  reason: string;
  startsAt: string;
  endsAt: string;
}

export interface RescueRecommendation {
  status: "ready" | "no_tasks" | "no_time";
  action: RescueAction | null;
  availableMinutes: number;
  message: string;
}

export function recommendRescueAction(input: {
  tasks: Task[];
  now?: Date | string | number;
  availability?: { start: string; end: string }[];
  busyBlocks?: { starts_at: string; ends_at: string }[];
  energyLevel?: RescueEnergyLevel;
  maxMinutes?: number;
}): RescueRecommendation;
