/**
 * Profile personalization: the app addresses the user by the name they
 * chose on the Profile page, conversationally and warmly — never cheesy,
 * never shaming. Name is optional; every line has a neutral fallback.
 * Pure functions so wording is testable; `seed` (usually the date key)
 * varies messages day to day instead of repeating one line forever.
 */

export function normalizeDisplayName(value) {
  if (typeof value !== "string") return "";
  // Collapse whitespace/newlines, cap length, strip control characters.
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return [...cleaned].slice(0, 60).join("").trim();
}

/** First word of the name — how you'd naturally address someone. */
export function firstName(value) {
  const name = normalizeDisplayName(value);
  return name ? name.split(" ")[0] : "";
}

export function isRtlName(value) {
  return /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(normalizeDisplayName(value));
}

function pick(lines, seed) {
  const text = String(seed ?? "");
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  return lines[hash % lines.length];
}

function vocative(name) {
  const first = firstName(name);
  return first ? `, ${first}` : "";
}

export function greetingLine(name, hour = new Date().getHours(), seed = "") {
  const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const tail = pick([
    "Ready to make progress?",
    "What are we working on today?",
    "One clear step at a time.",
    "Let's make today count.",
  ], seed);
  return `${part}${vocative(name)}. ${tail}`;
}

export function dashboardBannerLine(name, seed = "") {
  const first = firstName(name);
  if (!first) return "Start with one meaningful task. The rest gets easier from there.";
  return pick([
    `${first}, start with one meaningful task. The rest gets easier from there.`,
    `Pick one thing, ${first} — momentum does the rest.`,
    `No need to do everything, ${first}. One good session is a win.`,
  ], seed);
}

export function goalLine(name, reached, seed = "") {
  const first = firstName(name);
  if (reached) {
    return first
      ? pick([`You reached today's goal, ${first}. Nice work.`, `Goal done, ${first} — that's a solid day.`], seed)
      : "You reached today's goal. Nice work.";
  }
  return first
    ? pick([`A little consistency adds up, ${first}.`, `You're on your way, ${first}.`], seed)
    : "A little consistency adds up.";
}

export function emptyTasksLine(name) {
  const first = firstName(name);
  return first
    ? `All clear, ${first}. Add a task when something comes up.`
    : "Add a task or bring in a sample workspace to explore StudyFlow.";
}

export function plannerLine(name) {
  const first = firstName(name);
  return first
    ? `${first}, let's turn your available time into a realistic plan — without crowding your day.`
    : "Turn your available time into a realistic plan, without crowding your day.";
}

export function planReadyLine(name, mode = "day") {
  const first = firstName(name);
  const scope = mode === "week" ? "week" : "day";
  return first
    ? `Plan ready, ${first} — review your ${scope} and apply it when it looks right.`
    : `Plan ready — review your ${scope} and apply it when it looks right.`;
}

/** Focus Room line by state: idle / running / paused / complete. */
export function focusLine(name, state, seed = "") {
  const first = firstName(name);
  switch (state) {
    case "running":
      return first
        ? pick([`You've got this, ${first}.`, `Steady, ${first} — one thing at a time.`, `In the zone, ${first}.`], seed)
        : "In the zone.";
    case "paused":
      return first ? `Paused, ${first}. Pick it back up when you're ready.` : "Paused. Pick it back up when you're ready.";
    case "complete":
      return first
        ? pick([`Session complete, ${first}. Well done.`, `That's done, ${first} — take a breath.`, `Nice work, ${first}. Session saved when you finish.`], seed)
        : "Session complete. Well done.";
    default:
      return first
        ? pick([`Ready when you are, ${first}.`, `Whenever you're ready, ${first}.`], seed)
        : "Ready when you are.";
  }
}

/** Notification body suffix for a completed session (shade / toast). */
export function sessionCompleteNotification(name, minutes) {
  const first = firstName(name);
  const base = `${minutes} min focused`;
  return first ? `Well done, ${first} — ${base}.` : `${base} — well done.`;
}
