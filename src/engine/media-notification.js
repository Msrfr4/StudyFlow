/**
 * Pure logic for the Android media notification (ambience soundscape /
 * My music), coordinated with — but separate from — the focus-timer
 * notification: different notification id and channel in Rust, so the
 * two coexist in the shade without replacing each other.
 *
 * The player in AmbiencePlayer.tsx is the single source of truth; this
 * module only translates its snapshot into the payload the native
 * foreground service renders, and decides what a background action
 * (shade button or MediaSession callback) may do to that snapshot.
 */

export const MEDIA_NOTIFICATION_ACTIONS = [
  "media-prev",
  "media-toggle",
  "media-next",
  "media-stop",
];

function cleanText(value, maxLength) {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/**
 * Build the media notification payload, or null when nothing is active
 * (never played, stopped from the shade, or the player unmounted).
 * `active` stays true while paused after playing, so the shade keeps a
 * Resume control; Stop is what dismisses the notification.
 */
export function buildMediaNotificationPayload({
  active = false,
  kind = "soundscape",
  playing = false,
  title = "",
  subtitle = "",
  queueLength = 0,
} = {}) {
  if (!active) return null;
  const isMusic = kind === "music";
  const cleanTitle = cleanText(title, 80) || (isMusic ? "My music" : "Ambience");
  const cleanSubtitle = cleanText(subtitle, 80);
  const state = playing ? "playing" : "paused";
  const body = cleanSubtitle
    ? `${cleanSubtitle} · ${playing ? "Playing" : "Paused"}`
    : isMusic
      ? `My music · ${playing ? "Playing" : "Paused"}`
      : `Soundscape · ${playing ? "Playing" : "Paused"}`;
  // Prev/next only make sense with somewhere to go: a music queue of
  // 2+, or the soundscape list (always cyclable). A single track gets
  // just play/pause + stop instead of dead skip buttons.
  const canSkip = !isMusic || queueLength > 1;
  return {
    state,
    kind: isMusic ? "music" : "soundscape",
    title: cleanTitle,
    body,
    // Kept separately so the native service can rebuild the body when a
    // background tap flips Playing/Paused before JS next syncs.
    subtitle: cleanSubtitle,
    actions: canSkip
      ? ["media-prev", "media-toggle", "media-next", "media-stop"]
      : ["media-toggle", "media-stop"],
  };
}

/**
 * Decide what a shade action may do. Returns "toggle" | "stop" |
 * "next" | "prev" or null for stale/unknown actions (e.g. a tap queued
 * before the player unmounted), so a late tap can never restart audio
 * the user already stopped by leaving the Focus Room.
 */
export function decideMediaNotificationAction(action, { active = false } = {}) {
  if (!active) return null;
  switch (action) {
    case "media-toggle":
      return "toggle";
    case "media-stop":
      return "stop";
    case "media-next":
      return "next";
    case "media-prev":
      return "prev";
    default:
      return null;
  }
}

/**
 * Section order in the Focus Room ambience panel: the user's own music
 * ALWAYS leads, even with an empty library, so its add prompt is the
 * first thing seen; the real-recording soundscapes follow. The
 * trackCount argument is kept for call-site compatibility and ignored.
 */
export function ambienceSectionOrder(_trackCount = 0) {
  return ["music", "soundscapes"];
}

