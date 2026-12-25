export type StudyDayStatus = "study" | "rest" | "exception" | "missed" | "upcoming" | "today_open";

export interface StudyDayMarker {
  date: string;
  day_type: "rest" | "exception";
  note: string;
  created_at?: string;
  updated_at?: string;
}

export interface StudyDayEvidence {
  date: string;
  seconds: number;
}

export interface StudyRhythmResult {
  today: string;
  todayStatus: StudyDayStatus;
  awaitingToday: boolean;
  currentStreakDays: number;
  studyDaysInStreak: number;
  restDaysInStreak: number;
  exceptionDaysInStreak: number;
  studyDaysLast30: number;
  streakStartDate: string | null;
  streakEndDate: string | null;
  includedDates: { date: string; status: StudyDayStatus; seconds: number }[];
  calendar: { date: string; status: StudyDayStatus; seconds: number; marker: { date: string; day_type: "rest" | "exception"; note: string } | null }[];
}

export function calculateStudyRhythm(input: {
  today: string;
  studyDays?: StudyDayEvidence[] | string[];
  markers?: StudyDayMarker[];
  calendarDays?: number;
}): StudyRhythmResult;
