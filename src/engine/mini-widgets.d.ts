export declare function clampWidgetPos(x: number, y: number, width: number, height: number, viewportWidth: number, viewportHeight: number): { x: number; y: number };
export declare function toggleMiniWidgets(timerOpen: boolean, translatorOpen: boolean): { timerOpen: boolean; translatorOpen: boolean };
export declare function parseWidgetPos(raw: string | null, fallback: { x: number; y: number }): { x: number; y: number };
