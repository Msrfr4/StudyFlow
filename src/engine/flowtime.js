/**
 * Flowtime break guidance.
 * Rule: after 15 minutes of focused work, suggest at least 5 minutes;
 * add 5 minutes for each complete 25-minute focus interval, capped at 20.
 * This is a gentle suggestion, never an automatic interruption.
 */
export function flowtimeBreakSuggestionMinutes(elapsedSeconds) {
  const seconds = Number(elapsedSeconds);
  const minutes = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds / 60) : 0;
  if (minutes < 15) return 0;
  return Math.min(20, Math.max(5, Math.floor(minutes / 25) * 5));
}
