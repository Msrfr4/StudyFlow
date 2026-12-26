//! Android ongoing focus-timer notification.
//!
//! Route chosen so the feature survives CI regenerating `gen/android`
//! (`tauri android init` on every run): the official
//! `tauri-plugin-notification` crate, driven from Rust only (no frontend
//! capability is granted, same pattern as `tauri-plugin-opener`). The
//! plugin's Android library and its `POST_NOTIFICATIONS` manifest entry
//! are merged into the generated Gradle project by Tauri itself, so no
//! generated file is ever edited by hand. The only generated-tree input
//! is the branded small/large icon drawables, copied in after init by
//! `scripts/patch-android-notification.mjs` (wired into the Android
//! workflow); without them the plugin falls back to a stock icon.
//!
//! No foreground service: the timer state lives in the webview and is
//! timestamp-based, and the shade countdown is an Android chronometer
//! (`setWhen` + `setUsesChronometer` + count-down), which keeps ticking
//! in the shade even if the app process is frozen/killed. A foreground
//! service would only be needed to *run code* in the background, which
//! this design deliberately avoids. Trade-off: shade actions are
//! activity intents (plugin behaviour), so Pause/Resume/Finish/Cancel
//! bring StudyFlow to the foreground and are then applied to the real
//! timer state in JS; a cold-start action whose intent is consumed
//! before the listener registers can be lost, in which case the
//! recovered session simply re-posts its notification on launch and the
//! user taps again. See docs/ANDROID_FOCUS_NOTIFICATION.md.
//!
//! Desktop: every entry point here is a no-op and the plugin is not
//! even linked (target-gated dependency), so Windows is unchanged.

use serde::Deserialize;
use std::collections::VecDeque;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Fixed id: one focus session => one shade notification, updated in
/// place on every state change instead of stacking new ones.
#[cfg(target_os = "android")]
const NOTIFICATION_ID: i32 = 7101;
#[cfg(target_os = "android")]
const CHANNEL_ID: &str = "focus-timer";
/// StudyFlow mint accent (src/styles/app.css --mint).
#[cfg(target_os = "android")]
pub(crate) const MINT_ACCENT: &str = "#8BD7B5";
#[cfg(target_os = "android")]
pub(crate) const SMALL_ICON: &str = "ic_stat_studyflow";
#[cfg(target_os = "android")]
pub(crate) const LARGE_ICON: &str = "studyflow_large_icon";

pub const ACTION_EVENT: &str = "focus-notification-action";
const KNOWN_ACTIONS: [&str; 5] = ["pause", "resume", "finish", "cancel", "tap"];

/// Payload built by the pure JS logic in src/engine/focus-notification.js.
/// The webview is the single source of truth for timer state; Rust only
/// renders what it is given, after validating the shape.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusNotificationPayload {
    pub state: String,
    pub title: String,
    pub body: String,
    #[allow(dead_code)]
    pub mode: String,
    #[allow(dead_code)]
    pub elapsed_seconds: i64,
    #[allow(dead_code)]
    pub remaining_seconds: i64,
    pub chronometer_when_ms: Option<i64>,
    pub count_down: bool,
    pub actions: Vec<String>,
}

impl FocusNotificationPayload {
    fn validate(&self) -> Result<(), String> {
        if !matches!(self.state.as_str(), "running" | "paused" | "complete") {
            return Err(format!("Unknown focus notification state: {}.", self.state));
        }
        if self.title.trim().is_empty() || self.title.chars().count() > 120 {
            return Err("Focus notification title is missing or too long.".into());
        }
        if self.body.chars().count() > 200 {
            return Err("Focus notification body is too long.".into());
        }
        if self.actions.is_empty()
            || self.actions.len() > 3
            || self
                .actions
                .iter()
                .any(|action| !matches!(action.as_str(), "pause" | "resume" | "finish" | "cancel"))
        {
            return Err("Focus notification actions are invalid.".into());
        }
        if let Some(when) = self.chronometer_when_ms {
            // Sane wall-clock window (2020..2100); a corrupt instant would
            // otherwise render an absurd chronometer in the shade.
            if !(1_577_836_800_000..=4_102_444_800_000).contains(&when) {
                return Err("Focus notification chronometer time is out of range.".into());
            }
        }
        Ok(())
    }

    /// Registered action-type id for this payload's button set.
    fn action_type_id(&self) -> &'static str {
        match self.state.as_str() {
            "running" => "focus-running",
            "paused" => "focus-paused",
            _ => "focus-complete",
        }
    }
}

/// Shade actions received before/without a live webview listener.
/// Drained by JS on startup so a tap that cold-started the app is not
/// dropped just because React had not subscribed yet.
#[derive(Default)]
pub struct PendingFocusActions(pub Mutex<VecDeque<String>>);

impl PendingFocusActions {
    fn push(&self, action: &str) {
        if !KNOWN_ACTIONS.contains(&action) {
            return;
        }
        if let Ok(mut queue) = self.0.lock() {
            // Only the latest few taps can still be meaningful; a stale
            // queue must never replay a burst of old actions.
            while queue.len() >= 4 {
                queue.pop_front();
            }
            queue.push_back(action.to_string());
        }
    }

    fn drain(&self) -> Vec<String> {
        match self.0.lock() {
            Ok(mut queue) => queue.drain(..).collect(),
            Err(_) => Vec::new(),
        }
    }
}

/// Called from the Tauri setup hook. On Android this registers the
/// shade action types and the action listener that forwards taps to
/// the main window (and queues them for the startup drain). Failures
/// are non-fatal: the timer must keep working without notifications.
pub fn setup(app: &AppHandle) {
    #[cfg(target_os = "android")]
    android::setup(app);
    #[cfg(not(target_os = "android"))]
    let _ = app;
}

/// Mirror the focus session into the shade (`None` removes it).
/// Returns a status string for diagnostics; JS ignores it.
#[tauri::command]
pub fn sync_focus_notification(
    app: AppHandle,
    window: tauri::WebviewWindow,
    payload: Option<FocusNotificationPayload>,
) -> Result<String, String> {
    if !crate::main_window_only(window.label()) {
        return Err("Not available in this window.".into());
    }
    if let Some(payload) = &payload {
        payload.validate()?;
    }
    #[cfg(target_os = "android")]
    {
        android::sync(&app, payload.as_ref())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (&app, &payload);
        Ok("unsupported".into())
    }
}

/// Drain shade actions queued before the webview listener existed.
#[tauri::command]
pub fn take_pending_focus_notification_actions(
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Result<Vec<String>, String> {
    if !crate::main_window_only(window.label()) {
        return Err("Not available in this window.".into());
    }
    Ok(app.state::<PendingFocusActions>().drain())
}

#[cfg(target_os = "android")]
pub(crate) mod android {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::Emitter;
    use tauri_plugin_notification::{
        Action, ActionType, Channel, Importance, NotificationExt, PermissionState,
    };

    static ACTION_TYPES_REGISTERED: AtomicBool = AtomicBool::new(false);
    static PERMISSION_REQUESTED: AtomicBool = AtomicBool::new(false);

    fn action_types() -> Vec<ActionType> {
        let button = |id: &str, title: &str| Action::builder(id, title).build();
        vec![
            ActionType::builder("focus-running")
                .actions(vec![
                    button("pause", "Pause"),
                    button("finish", "Finish"),
                    button("cancel", "Cancel"),
                ])
                .build(),
            ActionType::builder("focus-paused")
                .actions(vec![
                    button("resume", "Resume"),
                    button("finish", "Finish"),
                    button("cancel", "Cancel"),
                ])
                .build(),
            ActionType::builder("focus-complete")
                .actions(vec![button("finish", "Finish"), button("cancel", "Cancel")])
                .build(),
        ]
    }

    fn ensure_action_types(app: &AppHandle) {
        if ACTION_TYPES_REGISTERED.load(Ordering::Relaxed) {
            return;
        }
        if app.notification().register_action_types(action_types()).is_ok() {
            ACTION_TYPES_REGISTERED.store(true, Ordering::Relaxed);
        }
    }

    pub fn setup(app: &AppHandle) {
        ensure_action_types(app);
        let handle = app.clone();
        let _ = app.notification().on_action(move |performed| {
            let action = performed.action_id().to_string();
            if !KNOWN_ACTIONS.contains(&action.as_str()) {
                return;
            }
            // Queue first (startup drain), then emit for the live
            // listener. JS dedupes by state: a queued action replayed
            // after the emit was already handled no longer applies to
            // the new snapshot and is ignored by the pure decider.
            handle.state::<PendingFocusActions>().push(&action);
            let _ = handle.emit_to(
                tauri::EventTarget::window("main"),
                ACTION_EVENT,
                action,
            );
        });
    }

    pub(crate) fn ensure_channel(app: &AppHandle, id: &str, name: &str, description: &str) {
        // Idempotent; re-creating also restores the channel if the user
        // deleted it in system settings. Importance Low = silent shade
        // entry, no heads-up popup while focusing. (Importance is locked
        // by Android after first creation.)
        let channel = Channel::builder(id, name)
            .description(description)
            .importance(Importance::Low)
            .lights(true)
            .light_color(MINT_ACCENT)
            .vibration(false)
            .build();
        let _ = app.notification().create_channel(channel);
    }

    /// Android 13+ POST_NOTIFICATIONS: ask once per app run, the first
    /// time a session actually starts (never on launch, never in a
    /// loop). Denied => silently no shade notification; the in-app
    /// timer is unaffected and we do not nag.
    pub(crate) fn ensure_permission(app: &AppHandle) -> bool {
        match app.notification().permission_state() {
            Ok(PermissionState::Granted) => true,
            Ok(PermissionState::Denied) => false,
            Ok(_) => {
                if PERMISSION_REQUESTED.swap(true, Ordering::Relaxed) {
                    return false;
                }
                matches!(
                    app.notification().request_permission(),
                    Ok(PermissionState::Granted)
                )
            }
            Err(_) => false,
        }
    }

    /// Shared branded ongoing-notification poster (timer + media):
    /// same icon/mint accent, caller picks id/channel/action type so
    /// the two notifications coexist without replacing each other.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn post_ongoing(
        app: &AppHandle,
        id: i32,
        channel_id: &str,
        title: &str,
        body: &str,
        action_type_id: &str,
        chronometer: Option<(i64, bool)>,
    ) -> Result<(), String> {
        let mut builder = app
            .notification()
            .builder()
            .id(id)
            .channel_id(channel_id)
            .title(title.to_string())
            .body(body.to_string())
            .icon(SMALL_ICON)
            .large_icon(LARGE_ICON)
            .icon_color(MINT_ACCENT)
            .ongoing()
            .action_type_id(action_type_id);
        if let Some((when, count_down)) = chronometer {
            builder = builder.when(when).uses_chronometer();
            if count_down {
                builder = builder.chronometer_count_down();
            }
        }
        builder.show().map_err(|e| e.to_string())
    }

    pub(crate) fn remove(app: &AppHandle, id: i32) {
        let _ = app.notification().remove_active(vec![id]);
    }

    pub fn sync(
        app: &AppHandle,
        payload: Option<&FocusNotificationPayload>,
    ) -> Result<String, String> {
        let Some(payload) = payload else {
            remove(app, NOTIFICATION_ID);
            return Ok("removed".into());
        };
        if !ensure_permission(app) {
            return Ok("permission-denied".into());
        }
        ensure_action_types(app);
        ensure_channel(app, CHANNEL_ID, "Focus timer", "Ongoing StudyFlow focus session with Pause, Finish and Cancel");
        post_ongoing(
            app,
            NOTIFICATION_ID,
            CHANNEL_ID,
            &payload.title,
            &payload.body,
            payload.action_type_id(),
            payload.chronometer_when_ms.map(|when| (when, payload.count_down)),
        )?;
        Ok("shown".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(state: &str, actions: Vec<&str>) -> FocusNotificationPayload {
        FocusNotificationPayload {
            state: state.into(),
            title: "Physics".into(),
            body: "Pomodoro · focusing".into(),
            mode: "pomodoro".into(),
            elapsed_seconds: 60,
            remaining_seconds: 1440,
            chronometer_when_ms: Some(1_800_000_000_000),
            count_down: true,
            actions: actions.into_iter().map(str::to_string).collect(),
        }
    }

    #[test]
    fn valid_payloads_pass_and_map_to_action_types() {
        assert!(payload("running", vec!["pause", "finish", "cancel"]).validate().is_ok());
        assert_eq!(
            payload("running", vec!["pause"]).action_type_id(),
            "focus-running"
        );
        assert_eq!(
            payload("paused", vec!["resume"]).action_type_id(),
            "focus-paused"
        );
        assert_eq!(
            payload("complete", vec!["finish"]).action_type_id(),
            "focus-complete"
        );
    }

    #[test]
    fn invalid_payloads_are_rejected() {
        assert!(payload("idle", vec!["pause"]).validate().is_err());
        assert!(payload("running", vec!["explode"]).validate().is_err());
        assert!(payload("running", vec![]).validate().is_err());
        let mut bad_when = payload("running", vec!["pause"]);
        bad_when.chronometer_when_ms = Some(42);
        assert!(bad_when.validate().is_err());
        let mut bad_title = payload("running", vec!["pause"]);
        bad_title.title = "   ".into();
        assert!(bad_title.validate().is_err());
    }

    #[test]
    fn pending_queue_keeps_only_known_recent_actions() {
        let queue = PendingFocusActions::default();
        queue.push("pause");
        queue.push("nonsense");
        queue.push("finish");
        queue.push("cancel");
        queue.push("tap");
        queue.push("resume");
        assert_eq!(queue.drain(), vec!["finish", "cancel", "tap", "resume"]);
        assert!(queue.drain().is_empty());
    }
}
