import type { FocusNotificationPayload } from "../engine/focus-notification.js";

/**
 * Bridge to the Android ongoing focus-timer notification.
 *
 * Android only: on desktop (and in a plain browser) every function here
 * is a no-op, so the Windows build behaves exactly as before. The Rust
 * commands are also compiled to no-ops off Android; the user-agent gate
 * just avoids pointless IPC on every timer state change.
 *
 * The notification itself is rendered natively (official
 * tauri-plugin-notification, driven from Rust): ongoing in the shade,
 * mint accent, chronometer countdown, Pause/Resume + Finish + Cancel
 * actions. Shade taps bring the app to the foreground and arrive back
 * here as "focus-notification-action" events; actions that fired while
 * the webview was not listening yet are queued in Rust and drained via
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

/** Actions queued in Rust before the webview listener existed. */
export async function takePendingFocusNotificationActions(): Promise<string[]> {
  if (!isAndroidApp()) return [];
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const actions = await invoke<string[]>("take_pending_focus_notification_actions");
    return Array.isArray(actions) ? actions.filter(a => typeof a === "string") : [];
  } catch {
    return [];
  }
}

/** Subscribe to shade actions ("pause" | "resume" | "finish" | "cancel" | "tap"). */
export async function listenFocusNotificationActions(
  handler: (action: string) => void,
): Promise<() => void> {
  if (!isAndroidApp()) return () => undefined;
  try {
    const { listen } = await import("@tauri-apps/api/event");
    return await listen<string>("focus-notification-action", event => {
      if (typeof event.payload === "string") handler(event.payload);
    });
  } catch {
    return () => undefined;
  }
}
