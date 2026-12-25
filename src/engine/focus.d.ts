export interface FocusSnapshot {
  /** Positive values count down; zero represents an open-ended Flowtime session. */
  targetSeconds: number;
  elapsedSeconds: number;
  running: boolean;
  startedAt: number | null;
}
export function elapsedFocusSeconds(state: FocusSnapshot, now?: number): number;
export function checkpointFocusState<T extends FocusSnapshot>(state: T, now?: number): T;
export function recoverFocusState<T extends FocusSnapshot>(state: T, now?: number, maxTrustedGapSeconds?: number): (T & { needsRecovery: boolean; recoveryGapSeconds: number }) | T;
