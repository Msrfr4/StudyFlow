export interface RequestGateStart { token: number; signal: AbortSignal }
export interface RequestGate {
  start(): RequestGateStart;
  cancel(): void;
  deactivate(): void;
  activate(): void;
  isCurrent(token: number): boolean;
  finish(token: number): void;
  readonly active: boolean;
}
export function createRequestGate(): RequestGate;
