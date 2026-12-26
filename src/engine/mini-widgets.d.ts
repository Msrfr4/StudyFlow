export declare function clampWidgetPos(x: number, y: number, width: number, height: number, viewportWidth: number, viewportHeight: number): { x: number; y: number };
export declare function toggleMiniWidgets(timerOpen: boolean, translatorOpen: boolean): { timerOpen: boolean; translatorOpen: boolean };
export declare function parseWidgetPos(raw: string | null, fallback: { x: number; y: number }, viewport?: { width: number; height: number; widgetWidth?: number; widgetHeight?: number }): { x: number; y: number };
export interface MiniTimerSnapshot { remaining: number; elapsed: number; target: number; mode: string; running: boolean; complete: boolean; endsAt?: number | null; sentAt?: number; version?: number }
export declare function deriveMiniTimerState<T extends MiniTimerSnapshot>(state: T, nowMs: number): T;
