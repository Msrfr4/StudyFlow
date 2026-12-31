export declare function clampWidgetPos(x: number, y: number, width: number, height: number, viewportWidth: number, viewportHeight: number): { x: number; y: number };
export declare function toggleMiniWidgets(timerOpen: boolean, translatorOpen: boolean): { timerOpen: boolean; translatorOpen: boolean };
export declare function parseWidgetPos(raw: string | null, fallback: { x: number; y: number }, viewport?: { width: number; height: number; widgetWidth?: number; widgetHeight?: number }): { x: number; y: number };
export interface MiniTimerSnapshot { remaining: number; elapsed: number; target: number; mode: string; running: boolean; complete: boolean; endsAt?: number | null; sentAt?: number; version?: number }
export type MiniTimerToggleAction = "pause" | "resume" | "start" | "none";
export declare function miniTimerToggleAction(state: Partial<MiniTimerSnapshot> | null | undefined): MiniTimerToggleAction;
export declare function deriveMiniTimerState<T extends MiniTimerSnapshot>(state: T, nowMs: number): T;
export type MiniKind = "timer" | "translator";
export interface MiniSize { width: number; height: number }
export declare const MINI_SIZE_LIMITS: Record<MiniKind, { minWidth: number; maxWidth: number; minHeight: number; maxHeight: number; defaultWidth: number; defaultHeight: number }>;
export declare const MINI_SIZE_PRESETS: Record<MiniKind, Array<{ id: string; width: number; height: number }>>;
export declare function miniSizeStorageKey(kind: MiniKind): string;
export declare function miniPosStorageKey(kind: MiniKind): string;
export declare function clampMiniSize(kind: MiniKind, width: number, height: number): MiniSize;
export declare function parseMiniSize(raw: string | null, kind: MiniKind): MiniSize;
export declare function resizeMiniSize(kind: MiniKind, start: MiniSize, dx: number, dy: number): MiniSize;
