import type { FocusSnapshot } from "./focus.js";

export declare const FOCUS_NOTIFICATION_ACTIONS: string[];
export declare function focusModeLabel(mode: string): string;
export declare function formatNotificationClock(totalSeconds: number): string;

export interface FocusNotificationPayload {
  state: "running" | "paused" | "complete";
  title: string;
  body: string;
  mode: string;
  elapsedSeconds: number;
  remainingSeconds: number;
  chronometerWhenMs: number | null;
  countDown: boolean;
  actions: string[];
}

export declare function buildFocusNotificationPayload(
  focus: FocusSnapshot | null | undefined,
  options?: { taskTitle?: string; now?: number },
): FocusNotificationPayload | null;

export declare function decideFocusNotificationAction(
  action: string,
  focus: FocusSnapshot | null | undefined,
  now?: number,
): "pause" | "resume" | "finish" | "cancel" | "open" | null;
