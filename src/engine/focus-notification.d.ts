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
  targetSeconds: number;
  chronometerWhenMs: number | null;
  countDown: boolean;
  actions: string[];
  autoRestart: boolean;
  sessionId: string | null;
}

export interface NotificationAction {
  id?: string;
  action: string;
  source?: string;
  timestampMs?: number;
  sessionId?: string;
}

export declare function normalizeNotificationAction(
  input: unknown,
): NotificationAction | null;

export declare function buildFocusNotificationPayload(
  focus: FocusSnapshot | null | undefined,
  options?: { taskTitle?: string; now?: number; autoRestart?: boolean; displayName?: string },
): FocusNotificationPayload | null;

export declare function decideFocusNotificationAction(
  action: string,
  focus: FocusSnapshot | null | undefined,
  now?: number,
  meta?: NotificationAction,
): "pause" | "resume" | "finish" | "cancel" | "complete" | "open" | null;
