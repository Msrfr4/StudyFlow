export interface QuickCaptureParse {
  title: string;
  dueAt: string | null;
  dueDate: string | null;
  hour: number | null;
  minute: number | null;
  hasDate: boolean;
  hasTime: boolean;
  needsTimeClarification: boolean;
  error: string | null;
}

export function parseQuickCapture(input: string, now?: Date): QuickCaptureParse;
export function resolveQuickCaptureDueAt(parsed: QuickCaptureParse, period: "am" | "pm"): string | null;
