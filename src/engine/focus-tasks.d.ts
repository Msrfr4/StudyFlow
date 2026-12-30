import type { PlannedBlock, Task } from "../lib/types";
export declare function isOpenTask(task: Task): boolean;
export declare function focusTaskBucket(task: Task, today: string): string;
export declare function groupFocusTasks(tasks: Task[], today: string, blocks?: PlannedBlock[]): { label: string; tasks: Task[] }[];
export declare function orderedFocusTasks(tasks: Task[], today: string, blocks?: PlannedBlock[]): Task[];
export declare function autoFocusTaskId(tasks: Task[], today: string, blocks?: PlannedBlock[]): string;
export declare function nextFocusTaskId(tasks: Task[], today: string, finishedId: string, blocks?: PlannedBlock[]): string;
export declare function plannedFocusTaskIds(blocks: PlannedBlock[], today: string): string[];
