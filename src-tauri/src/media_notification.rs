//! Android media notification for ambience soundscapes / My music.
//!
//! Rendered by the same local foreground-service plugin as the focus
//! timer (`tauri-plugin-studyflow-service`, see focus_notification.rs
//! and docs/ANDROID_FOCUS_NOTIFICATION.md), but a **separate
//! notification id (7102) and channel (`ambience`)**, so timer and
//! media entries coexist in the shade and never replace each other.
//! Permission handling is shared with the timer module, so the user is
//! only ever asked for POST_NOTIFICATIONS once.
//!
//! Prev / Play-Pause / Next / Stop are broadcast actions: they apply
//! to the persisted media snapshot and queue for JS **without opening
//! the app**. The service also owns a platform MediaSession (no
//! Media3) for lock-screen/system controls. Playback itself is still
//! the webview player; the foreground service keeps the process alive
//! for it, but aggressive OEM battery killing can still stall WebAudio
//! on some devices (documented, not faked).
//!
//! Desktop: no-ops, plugin not linked, behaviour unchanged.

use crate::focus_notification::PendingAction;
use serde::Deserialize;
use std::collections::VecDeque;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[allow(dead_code)] // used by the Android routing only
pub const ACTION_EVENT: &str = "media-notification-action";
#[allow(dead_code)]
const KNOWN_ACTIONS: [&str; 4] = ["media-prev", "media-toggle", "media-next", "media-stop"];

/// Payload built by the pure JS logic in src/engine/media-notification.js.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // kind is read only on Android
pub struct MediaNotificationPayload {
    pub state: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub subtitle: String,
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
        if self.body.chars().count() > 200 || self.subtitle.chars().count() > 120 {
            return Err("Media notification body is too long.".into());
        }
        if self.actions.is_empty()
            || self.actions.len() > 4
            || self
                .actions
                .iter()
                .any(|a| !KNOWN_ACTIONS.contains(&a.as_str()))
            || !self.actions.iter().any(|a| a == "media-toggle")
            || !self.actions.iter().any(|a| a == "media-stop")
        {
            return Err("Media notification actions are invalid.".into());
        }
        Ok(())
    }
}

/// Shade actions received before/without a live webview listener,
/// drained by JS on player mount (same pattern as the timer module).
/// Routing into this queue happens in focus_notification::android::setup,
/// the single plugin-listener registration.
#[derive(Default)]
pub struct PendingMediaActions(pub Mutex<VecDeque<PendingAction>>);

impl PendingMediaActions {
    #[allow(dead_code)] // Android routing + tests
    pub(crate) fn push(&self, action: PendingAction) {
        if !KNOWN_ACTIONS.contains(&action.action.as_str()) {
            return;
        }
        if let Ok(mut queue) = self.0.lock() {
            if queue.iter().any(|queued| queued.id == action.id) {
                return;
            }
            while queue.len() >= 8 {
                queue.pop_front();
            }
            queue.push_back(action);
        }
    }

    fn is_empty(&self) -> bool {
        self.0.lock().map(|queue| queue.is_empty()).unwrap_or(true)
    }

    fn drain(&self) -> Vec<PendingAction> {
        match self.0.lock() {
            Ok(mut queue) => queue.drain(..).collect(),
            Err(_) => Vec::new(),
        }
    }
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
        // Same stale-sync guard as the timer: never overwrite a
        // background-applied media snapshot before JS drains the tap.
        if !app.state::<PendingMediaActions>().is_empty() {
            return Ok("pending-actions".into());
        }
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
) -> Result<Vec<PendingAction>, String> {
    if !crate::main_window_only(window.label()) {
        return Err("Not available in this window.".into());
    }
    let actions = app.state::<PendingMediaActions>().drain();
    #[cfg(target_os = "android")]
    crate::focus_notification::android::acknowledge(&app, &actions);
    Ok(actions)
}

#[cfg(target_os = "android")]
mod android {
    use super::*;
    use crate::focus_notification::android as shared;
    use tauri_plugin_studyflow_service::{MediaSnapshot, StudyFlowServiceExt};

    pub fn sync(
        app: &AppHandle,
        payload: Option<&MediaNotificationPayload>,
    ) -> Result<String, String> {
        let Some(payload) = payload else {
            return app.studyflow_service().sync_media(None);
        };
        // Shared with the timer notification: one permission prompt max,
        // requested on first play if no session asked yet.
        if !shared::ensure_permission(app) {
            return Ok("permission-denied".into());
        }
        let snapshot = MediaSnapshot {
            state: payload.state.clone(),
            kind: payload.kind.clone(),
            title: payload.title.clone(),
            body: payload.body.clone(),
            subtitle: payload.subtitle.clone(),
            actions: payload.actions.clone(),
        };
        app.studyflow_service().sync_media(Some(&snapshot))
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
            subtitle: String::new(),
            actions: actions.into_iter().map(str::to_string).collect(),
        }
    }

    fn pending(id: &str, action: &str) -> PendingAction {
        PendingAction {
            id: id.into(),
            action: action.into(),
            source: "notification".into(),
            timestamp_ms: 1_800_000_000_000,
            session_id: None,
        }
    }

    #[test]
    fn invalid_payloads_are_rejected() {
        assert!(payload("buffering", vec!["media-toggle", "media-stop"])
            .validate()
            .is_err());
        // Toggle and stop are mandatory; foreign (timer) actions are not ours.
        assert!(payload("playing", vec!["media-next"]).validate().is_err());
        assert!(payload("playing", vec!["pause", "media-stop"])
            .validate()
            .is_err());
        assert!(payload("playing", vec!["media-toggle", "media-stop"])
            .validate()
            .is_ok());
        assert!(payload(
            "playing",
            vec!["media-prev", "media-toggle", "media-next", "media-stop"]
        )
        .validate()
        .is_ok());
    }

    #[test]
    fn pending_queue_keeps_only_media_actions_and_dedupes_by_id() {
        let queue = PendingMediaActions::default();
        queue.push(pending("1", "media-next"));
        queue.push(pending("1", "media-next"));
        queue.push(pending("2", "pause"));
        queue.push(pending("3", "tap"));
        queue.push(pending("4", "media-stop"));
        let drained = queue.drain();
        assert_eq!(
            drained
                .iter()
                .map(|a| a.action.as_str())
                .collect::<Vec<_>>(),
            vec!["media-next", "media-stop"]
        );
    }
}
