export interface FocusSnapshot {
  targetSeconds: number;
  elapsedSeconds: number;
  mode?: string;
  running: boolean;
  startedAt: number | null;
  firstStartedAt?: number | null;
  sessionId?: string | null;
}
export function elapsedFocusSeconds(state: FocusSnapshot, now?: number): number;
export function ensureFocusSessionId<T extends FocusSnapshot>(state: T, generate: () => string): T & { sessionId: string | null };
export function checkpointFocusState<T extends FocusSnapshot>(state: T, now?: number): T;
export function recoverFocusState<T extends FocusSnapshot>(state: T, now?: number, maxTrustedGapSeconds?: number): (T & { needsRecovery: boolean; recoveryGapSeconds: number }) | T;
export function hasPausedFocusSession(state: FocusSnapshot): boolean;
export function pausedFocusReplacementConfirmation(state: FocusSnapshot, action: string): string | null;
export function isFocusSessionComplete(state: FocusSnapshot): boolean;
export function focusPrimaryAction(state: FocusSnapshot): "finish" | "pause" | "resume" | "start";
export function shouldAutoRestartFocus(state: FocusSnapshot, enabled: boolean): boolean;
export function buildAutoRestartedFocusState<T extends FocusSnapshot & { taskId?: string }>(state: T, options: { now?: number; sessionId: string }): { taskId: string; mode: string; targetSeconds: number; elapsedSeconds: number; running: boolean; startedAt: number; firstStartedAt: number; sessionId: string; needsRecovery: boolean; recoveryGapSeconds: number };
