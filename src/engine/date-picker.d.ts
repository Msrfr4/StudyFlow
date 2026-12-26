export interface DateKeyParts { year: number; month: number; day: number }
export interface CalendarCell { dateKey: string; day: number; inMonth: boolean }
export declare function parseDateKey(value: string): DateKeyParts | null;
export declare function dateKeyFromParts(year: number, month: number, day: number): string;
export declare function todayDateKey(now?: Date): string;
export declare function defaultDueDateKey(now?: Date): string;
export declare function shiftMonth(year: number, month: number, delta: number): { year: number; month: number };
export declare function buildCalendarGrid(year: number, month: number): CalendarCell[];
export declare function isBeforeDateKey(dateKey: string, minKey: string): boolean;
