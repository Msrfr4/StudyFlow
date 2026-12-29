import type { MediaNotificationPayload } from "../engine/media-notification.js";
import { normalizeNotificationAction } from "../engine/focus-notification.js";
import { isAndroidApp, type NotificationAction } from "./focus-notification";

/**
 * Bridge to the Android media notification for ambience/music.
 *
 * Two layers:
 * 1. A native ongoing shade notification via the local foreground
 *    service (crates/tauri-plugin-studyflow-service, separate id/channel
 *    from the focus-timer notification) with Prev / Play-Pause / Next /
 *    Stop buttons that work WITHOUT opening the app, plus a platform
 *    MediaSession for lock-screen/system controls. This is the
 *    guaranteed shade presence.
 * 2. The Web MediaSession API (navigator.mediaSession) with metadata
 *    and the same handlers on every platform: on Windows, WebView2
 *    surfaces it in the system media overlay (SMTC) and routes media
 *    keys (play/pause/stop/next/prev) to it, so music can be stopped
 *    without opening the app; on Android it covers lock-screen
 *    controls where the WebView supports it. Layer 1 does not depend
 *    on it.
 *    See docs/ANDROID_FOCUS_NOTIFICATION.md.
 */

let lastSignature: string | null = null;

export async function syncMediaNotification(
  payload: MediaNotificationPayload | null,
): Promise<void> {
  if (!isAndroidApp()) return;
  const signature = payload ? JSON.stringify(payload) : "null";
  if (signature === lastSignature) return;
  lastSignature = signature;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("sync_media_notification", { payload });
  } catch {
    lastSignature = null;
  }
}

export async function takePendingMediaNotificationActions(): Promise<NotificationAction[]> {
  if (!isAndroidApp()) return [];
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const actions = await invoke<unknown[]>("take_pending_media_notification_actions");
    if (!Array.isArray(actions)) return [];
    return actions
      .map(normalizeNotificationAction)
      .filter((action): action is NotificationAction => action !== null);
  } catch {
    return [];
  }
}

export async function listenMediaNotificationActions(
  handler: (action: NotificationAction) => void,
): Promise<() => void> {
  if (!isAndroidApp()) return () => undefined;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<unknown>("media-notification-action", event => {
      const action = normalizeNotificationAction(event.payload);
      if (action) handler(action);
    });
  } catch {
    return () => undefined;
  }
}

export interface MediaSessionHandlers {
  play: () => void;
  pause: () => void;
  stop: () => void;
  next: () => void;
  prev: () => void;
}

/**
 * Mirror playback into the Web MediaSession API. Pass null to clear.
 * Every call is guarded: unsupported WebViews simply skip this layer.
 */
export function syncWebMediaSession(
  payload: MediaNotificationPayload | null,
  handlers: MediaSessionHandlers,
  position?: { positionSeconds: number; durationSeconds: number },
): void {
  try {
    const session = navigator.mediaSession;
    if (!session) return;
    if (!payload) {
      session.metadata = null;
      session.playbackState = "none";
      for (const action of ["play", "pause", "stop", "nexttrack", "previoustrack"] as const) {
        try { session.setActionHandler(action, null); } catch { /* unsupported action */ }
      }
      return;
    }
    if (typeof MediaMetadata !== "undefined") {
      session.metadata = new MediaMetadata({
        title: payload.title,
        artist: payload.kind === "music" ? "StudyFlow · My music" : "StudyFlow · Ambience",
        album: "StudyFlow Focus Room",
      });
    }
    session.playbackState = payload.state === "playing" ? "playing" : "paused";
    const bind = (action: MediaSessionAction, handler: () => void) => {
      try { session.setActionHandler(action, handler); } catch { /* unsupported action */ }
    };
    bind("play", handlers.play);
    bind("pause", handlers.pause);
    bind("stop", handlers.stop);
    bind("nexttrack", handlers.next);
    bind("previoustrack", handlers.prev);
    if (
      position
      && Number.isFinite(position.durationSeconds)
      && position.durationSeconds > 0
      && typeof session.setPositionState === "function"
    ) {
      try {
        session.setPositionState({
          duration: position.durationSeconds,
          position: Math.min(Math.max(0, position.positionSeconds), position.durationSeconds),
          playbackRate: 1,
        });
      } catch { /* position state is best-effort */ }
    }
  } catch {
    /* MediaSession is an enhancement layer; never break playback. */
  }
}
