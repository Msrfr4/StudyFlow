export interface DailyRow { day: string; seconds: number; sessions?: number }
export interface HourlyRow { hour: number; seconds: number; sessions?: number }
export interface SubjectRow { subjectId?: string | null; subject_id?: string | null; name: string; color?: string; seconds: number; sessions?: number }
export interface ExamRow { id: string; title: string; subjectId?: string | null; subjectName?: string | null; color?: string; startsAt: string }
export interface Insight { id: string; kind: string; title: string; text: string }
export interface HeatmapCell { day: string; seconds: number; sessions: number; level: number; isToday: boolean }
export interface WeekTotals { seconds: number; sessions: number; avgSeconds: number }
export interface BalanceRow { subjectId: string | null; name: string; color: string; seconds: number; sessions: number; share: number }
export interface ExamCountdown { id: string; title: string; subjectId: string | null; subjectName: string | null; color: string; startsAt: string; daysLeft: number; studiedSeconds: number }

export function dayDiff(fromKey: string, toKey: string): number | null;
export function weeklyComparison(dailyRows: DailyRow[], today: string): {
  thisWeek: WeekTotals; lastWeek: WeekTotals;
  changes: { seconds: number | null; sessions: number | null; avgSeconds: number | null };
};
export function buildHeatmap(dailyRows: DailyRow[], today: string, weeks?: number): {
  weeks: (HeatmapCell | null)[][]; maxSeconds: number; totalSeconds: number;
};
export function subjectBalance(rows: SubjectRow[]): BalanceRow[];
export function longestStreak(studyDays: ({ date: string; seconds?: number } | string)[], markers?: { date: string; day_type: string }[]): number;
export function bestDay(dailyRows: DailyRow[]): { day: string; seconds: number; sessions: number } | null;
export function bestFocusWindow(hourlyRows: HourlyRow[]): { startHour: number; endHour: number; seconds: number; sessions: number; share: number } | null;
export function formatHour(hour: number): string;
export function buildInsights(input: {
  today: string; daily?: DailyRow[]; hourly?: HourlyRow[];
  bySubjectWeek?: SubjectRow[]; bySubjectAll?: SubjectRow[];
  exams?: ExamRow[]; studyDays?: ({ date: string; seconds?: number } | string)[];
}): Insight[];
export function examCountdowns(exams: ExamRow[], bySubjectAll: SubjectRow[], today: string): ExamCountdown[];
