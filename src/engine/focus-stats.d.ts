export function localDayKey(date: Date): string;
export function localMidnightISO(date: Date, offsetDays?: number): string;
export function sevenDayWindow(now?: Date): { startISO: string; endISO: string; days: string[] };
export function fillDailyTotals(
  rows: readonly { day: string; seconds: number }[],
  days: readonly string[],
): { day: string; seconds: number }[];
