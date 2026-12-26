import type { PlannedBlock, ScheduleProposal, Task } from "../lib/types";

export const MOBILE_PRIMARY_IDS: string[];
export const MOBILE_LABELS: Record<string, string>;
export function isMobilePrimary(id: string): boolean;
export function moreDestinationIds(allIds: string[]): string[];

export type TaskRange = "today" | "upcoming" | "all";
export function filterTasksByRange(tasks: Task[], range: TaskRange, todayKey: string): Task[];
export function groupTasksForMobile(
  tasks: Task[],
  todayKey: string,
): { name: string; items: Task[] }[];

export type UpNext =
  | { kind: "block"; block: PlannedBlock; task: Task | null }
  | { kind: "task"; task: Task };
export function pickUpNext(blocks: PlannedBlock[], tasks: Task[], nowISO: string): UpNext | null;

export function plannerDateStrip(centerKey: string, count?: number): string[];
export type PlannerBlockKind =
  | "study" | "break" | "lecture" | "exam" | "locked" | "proposed" | "personal";
export function plannerBlockKind(
  block: PlannedBlock | ScheduleProposal,
  options?: { proposed?: boolean },
): PlannerBlockKind;
export const PLANNER_KIND_LABELS: Record<PlannerBlockKind, string>;
