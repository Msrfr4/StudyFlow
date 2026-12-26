export declare const TOUR_STORAGE_KEY: string;
export declare const TOUR_SEEN_VALUE: string;
export declare const TOUR_STEP_IDS: readonly [
  "welcome",
  "focus-room",
  "planner-tasks",
  "ai",
  "statistics",
  "ambience",
  "mini-widgets",
  "done",
];
export type TourStepId = (typeof TOUR_STEP_IDS)[number];
export declare const TOUR_SWIPE_THRESHOLD_PX: number;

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
export declare function resolveTourSwipe(deltaX: number, deltaY: number, thresholdPx?: number): -1 | 0 | 1;
