//! Android media notification for ambience soundscapes / My music.
//!
//! Same CI-surviving route as the focus-timer notification (official
//! `tauri-plugin-notification` driven from Rust; see
//! focus_notification.rs and docs/ANDROID_FOCUS_NOTIFICATION.md), but a
//! **separate notification id and channel**, so timer and media entries
//! coexist in the shade and never replace each other. Permission
//! handling and the branded poster are shared with the timer module, so
//! the user is only ever asked for POST_NOTIFICATIONS once.
//!
//! Honest scope: the plugin renders a standard ongoing notification
//! with action buttons — it cannot attach an Android MediaSession token
//! or MediaStyle, so this is "media-style" (track/soundscape title,
//! branding, Prev / Play-Pause / Next / Stop), not a system media
//! session. The webview additionally feeds the Web MediaSession API
//! (src/lib/media-notification.ts), which some Android WebViews surface
//! as lock-screen media controls. A true native MediaSession would need
//! a custom Kotlin plugin plus a media foreground service; that is
//! documented as future work rather than faked here.
//!
//! Tap on the notification body is handled by the focus-timer module's
//! listener (both receive it; it opens the Focus Room, which is also
//! where the player lives), so this module deliberately ignores `tap`.
//!
//! Desktop: no-ops, plugin not linked, behaviour unchanged.

use serde::Deserialize;
use std::collections::VecDeque;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Distinct from the focus-timer notification id (7101).
#[cfg(target_os = "android")]
const NOTIFICATION_ID: i32 = 7102;
#[cfg(target_os = "android")]
const CHANNEL_ID: &str = "media-playback";

pub const ACTION_EVENT: &str = "media-notification-action";
const KNOWN_ACTIONS: [&str; 4] = ["media-prev", "media-toggle", "media-next", "media-stop"];

/// Payload built by the pure JS logic in src/engine/media-notification.js.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaNotificationPayload {
    pub state: String,
    #[allow(dead_code)]
    pub kind: String,
    pub title: String,
    pub body: String,
    pub actions: Vec<String>,
}

impl MediaNotificationPayload {
    fn validate(&self) -> Result<(), String> {
        if !matches!(self.state.as_str(), "playing" | "paused") {
            return Err(format!("Unknown media notification state: {}.", self.state));
        }
        if self.title.trim().is_empty() || self.title.chars().count() > 120 {
            return Err("Media notification title is missing or too long.".into());
        }
        if self.body.chars().count() > 200 {
            return Err("Media notification body is too long.".into());
        }
        if self.actions.is_empty()
            || self.actions.len() > 4
            || self.actions.iter().any(|a| !KNOWN_ACTIONS.contains(&a.as_str()))
            || !self.actions.iter().any(|a| a == "media-toggle")
            || !self.actions.iter().any(|a| a == "media-stop")
        {
            return Err("Media notification actions are invalid.".into());
        }
        Ok(())
    }

    /// Registered action-type id: play/pause label and skip buttons
    /// depend on state and queue size, encoded by the JS payload.
    fn action_type_id(&self) -> &'static str {
        let can_skip = self.actions.iter().any(|a| a == "media-next");
        match (self.state.as_str(), can_skip) {
            ("playing", true) => "media-playing-skip",
            ("playing", false) => "media-playing",
            (_, true) => "media-paused-skip",
            (_, false) => "media-paused",
        }
    }
}

/// Shade actions received before/without a live webview listener,
/// drained by JS on player mount (same pattern as the timer module).
#[derive(Default)]
pub struct PendingMediaActions(pub Mutex<VecDeque<String>>);

impl PendingMediaActions {
    fn push(&self, action: &str) {
        if !KNOWN_ACTIONS.contains(&action) {
            return;
        }
        if let Ok(mut queue) = self.0.lock() {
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

pub fn setup(app: &AppHandle) {
    #[cfg(target_os = "android")]
    android::setup(app);
    #[cfg(not(target_os = "android"))]
    let _ = app;
}

/// Mirror playback into the shade (`None` removes the notification).
#[tauri::command]
pub fn sync_media_notification(
    app: AppHandle,
    window: tauri::WebviewWindow,
    payload: Option<MediaNotificationPayload>,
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

#[tauri::command]
pub fn take_pending_media_notification_actions(
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Result<Vec<String>, String> {
    if !crate::main_window_only(window.label()) {
        return Err("Not available in this window.".into());
    }
    Ok(app.state::<PendingMediaActions>().drain())
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use crate::focus_notification::android as shared;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::Emitter;
    use tauri_plugin_notification::{Action, ActionType, NotificationExt};

    static ACTION_TYPES_REGISTERED: AtomicBool = AtomicBool::new(false);

    fn action_types() -> Vec<ActionType> {
        let button = |id: &str, title: &str| Action::builder(id, title).build();
        let set = |id: &str, toggle_label: &str, skip: bool| {
            let mut actions = Vec::new();
            if skip {
                actions.push(button("media-prev", "Previous"));
            }
            actions.push(button("media-toggle", toggle_label));
            if skip {
                actions.push(button("media-next", "Next"));
            }
            actions.push(button("media-stop", "Stop"));
            ActionType::builder(id).actions(actions).build()
        };
        vec![
            set("media-playing-skip", "Pause", true),
            set("media-playing", "Pause", false),
            set("media-paused-skip", "Play", true),
            set("media-paused", "Play", false),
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
            // Timer actions and body taps belong to the focus module.
            if !KNOWN_ACTIONS.contains(&action.as_str()) {
                return;
            }
            handle.state::<PendingMediaActions>().push(&action);
            let _ = handle.emit_to(tauri::EventTarget::window("main"), ACTION_EVENT, action);
        });
    }

    pub fn sync(
        app: &AppHandle,
        payload: Option<&MediaNotificationPayload>,
    ) -> Result<String, String> {
        let Some(payload) = payload else {
            shared::remove(app, NOTIFICATION_ID);
            return Ok("removed".into());
        };
        // Shared with the timer notification: one permission prompt max.
        if !shared::ensure_permission(app) {
            return Ok("permission-denied".into());
        }
        ensure_action_types(app);
        shared::ensure_channel(
            app,
            CHANNEL_ID,
            "Ambience & music",
            "StudyFlow soundscape and music playback controls",
        );
        shared::post_ongoing(
            app,
            NOTIFICATION_ID,
            CHANNEL_ID,
            &payload.title,
            &payload.body,
            payload.action_type_id(),
            None,
        )?;
        Ok("shown".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(state: &str, actions: Vec<&str>) -> MediaNotificationPayload {
        MediaNotificationPayload {
            state: state.into(),
            kind: "music".into(),
            title: "Track".into(),
            body: "My music · Playing".into(),
            actions: actions.into_iter().map(str::to_string).collect(),
        }
    }

    #[test]
    fn action_type_reflects_state_and_skip_availability() {
        assert_eq!(
            payload("playing", vec!["media-prev", "media-toggle", "media-next", "media-stop"])
                .action_type_id(),
            "media-playing-skip"
        );
        assert_eq!(
            payload("paused", vec!["media-toggle", "media-stop"]).action_type_id(),
            "media-paused"
        );
    }

    #[test]
    fn invalid_payloads_are_rejected() {
        assert!(payload("buffering", vec!["media-toggle", "media-stop"]).validate().is_err());
        // Toggle and stop are mandatory; foreign (timer) actions are not ours.
        assert!(payload("playing", vec!["media-next"]).validate().is_err());
        assert!(payload("playing", vec!["pause", "media-stop"]).validate().is_err());
        assert!(payload("playing", vec!["media-toggle", "media-stop"]).validate().is_ok());
    }

    #[test]
    fn pending_queue_keeps_only_media_actions() {
        let queue = PendingMediaActions::default();
        queue.push("media-next");
        queue.push("pause");
        queue.push("tap");
        queue.push("media-stop");
        assert_eq!(queue.drain(), vec!["media-next", "media-stop"]);
    }
}
