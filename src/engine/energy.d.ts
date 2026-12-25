import type { Task } from "../lib/types";

export type EnergyLevel = "high" | "medium" | "low";

export interface EnergyRecommendation {
  task: Task;
  remainingMinutes: number;
  score: number;
  isUrgent: boolean;
  fitLabel: string;
  reason: string;
  dueTimestamp: number;
}

export function recommendEnergyTasks(input: {
  tasks: Task[];
  energyLevel?: EnergyLevel;
  now?: Date | string | number;
  limit?: number;
}): EnergyRecommendation[];
