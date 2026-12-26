import {
  normalizeNotificationAction,
  type FocusNotificationPayload,
  type NotificationAction,
} from "../engine/focus-notification.js";

export type { NotificationAction };

/**
 * Bridge to the Android ongoing focus-timer notification.
 *
 * Android only: on desktop (and in a plain browser) every function here
 * is a no-op, so the Windows build behaves exactly as before. The Rust
 * commands are also compiled to no-ops off Android; the user-agent gate
 * just avoids pointless IPC on every timer state change.
 *
 * The notification is rendered natively by the local foreground-service
 * plugin (crates/tauri-plugin-studyflow-service, driven from Rust):
 * ongoing in the shade, mint accent, chronometer countdown, and
 * Pause/Resume + Finish + Cancel buttons that work WITHOUT opening the
 * app. Background taps arrive here as "focus-notification-action"
 * events carrying {id, action, source, timestampMs, sessionId}; taps
 * that landed while the webview was not listening are queued durably
 * (Kotlin) + in Rust and drained via
 * takePendingFocusNotificationActions() on startup.
 */

export function isAndroidApp(): boolean {
  try {
    return /Android/i.test(navigator.userAgent || "");
  } catch {
    return false;
  }
}

let lastSignature: string | null = null;

/**
 * Mirror the current focus session into the shade. Pass null to remove
 * the notification (finish/discard/idle). Identical payloads are
 * deduped so UI ticks never re-post the notification; the chronometer
 * counts on its own between real state changes.
 */
export async function syncFocusNotification(
  payload: FocusNotificationPayload | null,
): Promise<void> {
  if (!isAndroidApp()) return;
  const signature = payload ? JSON.stringify(payload) : "null";
  if (signature === lastSignature) return;
  lastSignature = signature;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("sync_focus_notification", { payload });
  } catch {
    // Notification permission denied or plugin unavailable: the timer
    // keeps working in-app; never surface this as a focus error. Allow
    // a later state change to retry.
    lastSignature = null;
  }
}

/** Actions queued before the webview listener existed (tap order). */
export async function takePendingFocusNotificationActions(): Promise<NotificationAction[]> {
  if (!isAndroidApp()) return [];
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const actions = await invoke<unknown[]>("take_pending_focus_notification_actions");
    if (!Array.isArray(actions)) return [];
    return actions
      .map(normalizeNotificationAction)
      .filter((action): action is NotificationAction => action !== null);
  } catch {
    return [];
  }
}

/** Subscribe to background actions (pause/resume/finish/cancel/complete/tap). */
export async function listenFocusNotificationActions(
  handler: (action: NotificationAction) => void,
): Promise<() => void> {
  if (!isAndroidApp()) return () => undefined;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<unknown>("focus-notification-action", event => {
      const action = normalizeNotificationAction(event.payload);
      if (action) handler(action);
    });
  } catch {
    return () => undefined;
  }
}
