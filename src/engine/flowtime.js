/**
 * Suggest a proportional Flowtime recovery break.
 * One minute per five focused minutes, with a 3–20 minute range.
 * Sessions shorter than five minutes do not trigger a break suggestion.
 */
export function suggestFlowtimeBreakMinutes(focusedSeconds) {
  const seconds = Number(focusedSeconds);
  if (!Number.isFinite(seconds) || seconds < 300) return 0;
  return Math.min(20, Math.max(3, Math.ceil(seconds / 300)));
}
