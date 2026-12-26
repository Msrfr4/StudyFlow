export interface DateKeyParts { year: number; month: number; day: number }
export interface CalendarCell { dateKey: string; day: number; inMonth: boolean }
export declare function parseDateKey(value: string): DateKeyParts | null;
export declare function dateKeyFromParts(year: number, month: number, day: number): string;
export declare function todayDateKey(now?: Date): string;
export declare function defaultDueDateKey(now?: Date): string;
export declare function shiftMonth(year: number, month: number, delta: number): { year: number; month: number };
export declare function buildCalendarGrid(year: number, month: number): CalendarCell[];
export declare function isBeforeDateKey(dateKey: string, minKey: string): boolean;
export declare function addDaysToDateKey(dateKey: string, delta: number): string | null;
export declare function addMonthsToDateKey(dateKey: string, delta: number): string | null;
export declare function initialFocusedDateKey(value: string, today: string, min?: string): string;
export declare function keyboardTargetDateKey(
  currentKey: string,
  key: string,
  options?: { shiftKey?: boolean; min?: string },
): string | null;
export declare function nextTrapIndex(count: number, currentIndex: number, shiftKey: boolean): number;
