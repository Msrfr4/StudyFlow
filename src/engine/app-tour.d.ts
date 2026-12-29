export declare const TOUR_STORAGE_KEY: string;
export declare const TOUR_SEEN_VALUE: string;

export type TourPage =
  | "dashboard"
  | "planner"
  | "tasks"
  | "focus"
  | "translator"
  | "statistics"
  | "settings";

export interface TourStepDef {
  id: string;
  page: TourPage;
  target: string;
  fallbackTarget?: string;
}

export declare const TOUR_STEPS: readonly TourStepDef[];
export declare const TOUR_STEP_IDS: readonly string[];
export type TourStepId = (typeof TOUR_STEPS)[number]["id"];

export interface TourStorage {
  getItem(key: string): string | null;
  setItem?(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface TourPlatformInput {
  userAgent?: string | null;
  platform?: string | null;
  userAgentData?: { platform?: string | null } | string | null;
  coarsePointer?: boolean;
  viewportWidth?: number;
  maxTouchPoints?: number;
}

export interface ShouldShowTourOptions extends TourPlatformInput {
  storage?: TourStorage | null;
}

export declare function isPhoneLike(input?: TourPlatformInput | null): boolean;
export declare function isAndroidLike(input?: string | TourPlatformInput | null): boolean;
export declare function hasSeenTour(storage?: TourStorage | null): boolean;
export declare function shouldShowTour(
  storage?: TourStorage | string | TourPlatformInput | ShouldShowTourOptions | null,
  platformInput?: string | TourPlatformInput | null,
): boolean;
export declare function markTourSeen(storage?: TourStorage | null): boolean;
export declare function resetTourSeen(storage?: TourStorage | null): boolean;
export declare function clampTourStep(index: number): number;

export interface TourRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpotlightLayoutInput {
  targetRect?: TourRect | null;
  bubbleSize?: { width: number; height: number };
  viewport: { width: number; height: number };
  safeInsets?: { top?: number; right?: number; bottom?: number; left?: number };
  reservedBottom?: number;
  margin?: number;
  gap?: number;
  spotlightPad?: number;
}

export type SpotlightPlacement = "below" | "above" | "right" | "left" | "center";

export interface SpotlightLayout {
  placement: SpotlightPlacement;
  spotlight: TourRect | null;
  bubble: { left: number; top: number; width: number };
  tailOffset: number;
  maxBubbleHeight: number;
}

export declare function computeSpotlightLayout(input: SpotlightLayoutInput): SpotlightLayout;
