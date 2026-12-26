//! Android ongoing focus-timer notification with background controls.
//!
//! Rendered natively by the local `tauri-plugin-studyflow-service`
//! crate (foreground service + manifest broadcast receiver, driven from
//! Rust only; no frontend capability is granted, same pattern as the
//! opener plugin). Shade Pause/Resume/Finish/Cancel therefore work
//! **without opening the app**: the receiver applies the tap to the
//! persisted Kotlin snapshot immediately and enqueues a durable,
//! timestamped action; this module routes those actions into the
//! pending queue below and emits them to the main window, where JS
//! applies them to the real timer at the tap timestamp (freeze on
//! pause, anchor on resume, save-up-to-tap on finish, direct discard
//! on shade cancel). See docs/ANDROID_FOCUS_NOTIFICATION.md.
//!
//! Desktop: every entry point here is a no-op and the plugin is not
//! even linked (target-gated dependency), so Windows is unchanged.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[allow(dead_code)] // used by the Android routing only
pub const ACTION_EVENT: &str = "focus-notification-action";
#[allow(dead_code)]
const KNOWN_ACTIONS: [&str; 6] = ["pause", "resume", "finish", "cancel", "complete", "tap"];

/// One background action as delivered to JS. `timestamp_ms` is the tap
/// time (not delivery time); `id` dedupes the live event against the
/// durable-queue flush / startup drain.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PendingAction {
    pub id: String,
    pub action: String,
    pub source: String,
    pub timestamp_ms: i64,
    #[serde(default)]
    pub session_id: Option<String>,
}

impl PendingAction {
    #[allow(dead_code)] // Android routing + tests
    pub fn is_focus_action(&self) -> bool {
        KNOWN_ACTIONS.contains(&self.action.as_str())
    }
}

/// Payload built by the pure JS logic in src/engine/focus-notification.js.
/// The webview is the single source of truth for timer state; Rust only
/// validates the shape and forwards it to the native service.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)] // several fields are read only on Android
pub struct FocusNotificationPayload {
    pub state: String,
    pub title: String,
    pub body: String,
    pub mode: String,
    pub elapsed_seconds: i64,
    pub remaining_seconds: i64,
    #[serde(default)]
    pub target_seconds: i64,
    pub chronometer_when_ms: Option<i64>,
    pub count_down: bool,
    pub actions: Vec<String>,
    #[serde(default)]
    pub auto_restart: bool,
    #[serde(default)]
    pub session_id: Option<String>,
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
        if !(0..=7 * 24 * 3600).contains(&self.target_seconds)
            || self.elapsed_seconds < 0
            || self.remaining_seconds < 0
        {
            return Err("Focus notification durations are out of range.".into());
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
}

/// Shade actions received before/without a live webview listener.
/// Drained by JS on startup so a tap that landed while the process or
/// webview was down is applied (at its tap timestamp) instead of lost.
#[derive(Default)]
pub struct PendingFocusActions(pub Mutex<VecDeque<PendingAction>>);

impl PendingFocusActions {
    #[allow(dead_code)] // Android routing + tests
    fn push(&self, action: PendingAction) {
        if !action.is_focus_action() {
            return;
        }
        if let Ok(mut queue) = self.0.lock() {
            if queue.iter().any(|queued| queued.id == action.id) {
                return;
            }
            // Only the latest few taps can still be meaningful; a stale
            // queue must never replay a burst of old actions.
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

/// Called from the Tauri setup hook. On Android this registers the
/// single background-action listener (focus + media routing lives in
/// `android::setup`). Failures are non-fatal: the timer must keep
/// working without notifications.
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
        // A background tap already updated the native snapshot and is
        // queued for JS; a stale JS sync (e.g. on cold start, before
        // the drain) must not overwrite that background-applied state.
        // Handling the action changes the JS snapshot, which re-syncs.
        if !app.state::<PendingFocusActions>().is_empty() {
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

/// Drain shade actions queued before the webview listener existed.
/// Draining acknowledges them in the durable Kotlin queue.
#[tauri::command]
pub fn take_pending_focus_notification_actions(
    app: AppHandle,
    window: tauri::WebviewWindow,
) -> Result<Vec<PendingAction>, String> {
    if !crate::main_window_only(window.label()) {
        return Err("Not available in this window.".into());
    }
    let actions = app.state::<PendingFocusActions>().drain();
    #[cfg(target_os = "android")]
    android::acknowledge(&app, &actions);
    Ok(actions)
}

#[cfg(target_os = "android")]
pub(crate) mod android {
    use super::*;
    use crate::media_notification::{PendingMediaActions, ACTION_EVENT as MEDIA_ACTION_EVENT};
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::Emitter;
    use tauri_plugin_studyflow_service::{
        FocusSnapshot, PermissionState, ServiceAction, StudyFlowServiceExt,
    };

    static PERMISSION_REQUESTED: AtomicBool = AtomicBool::new(false);
    /// Ids already routed this process run: the durable-queue flush on
    /// listener registration replays actions that may also have arrived
    /// live, and each tap must apply exactly once.
    static SEEN_ACTION_IDS: Mutex<VecDeque<String>> = Mutex::new(VecDeque::new());

    fn first_delivery(id: &str) -> bool {
        match SEEN_ACTION_IDS.lock() {
            Ok(mut seen) => {
                if seen.iter().any(|known| known == id) {
                    return false;
                }
                while seen.len() >= 64 {
                    seen.pop_front();
                }
                seen.push_back(id.to_string());
                true
            }
            Err(_) => true,
        }
    }

    fn route(handle: &AppHandle, action: ServiceAction) {
        if !first_delivery(&action.id) {
            return;
        }
        let pending = PendingAction {
            id: action.id,
            action: action.action,
            source: action.source,
            timestamp_ms: action.timestamp_ms,
            session_id: action.session_id,
        };
        // Queue first (startup drain), then emit for the live
        // listener. JS dedupes by id and the pure decider rejects
        // actions that no longer fit the snapshot, so the drain
        // copy of a live-handled tap is harmless.
        if pending.is_focus_action() {
            handle.state::<PendingFocusActions>().push(pending.clone());
            let _ = handle.emit_to(tauri::EventTarget::window("main"), ACTION_EVENT, pending);
        } else if pending.action.starts_with("media-") {
            handle.state::<PendingMediaActions>().push(pending.clone());
            let _ = handle.emit_to(
                tauri::EventTarget::window("main"),
                MEDIA_ACTION_EVENT,
                pending,
            );
        }
    }

    pub fn setup(app: &AppHandle) {
        let handle = app.clone();
        let _ = app
            .studyflow_service()
            .on_action(move |action: ServiceAction| route(&handle, action));
        // Flush the durable Kotlin queue: taps that landed while the
        // process was dead are routed now (deduped by id against any
        // live delivery), so the JS startup drain can apply them.
        if let Ok(pending) = app.studyflow_service().take_pending_actions() {
            for action in pending {
                route(app, action);
            }
        }
    }

    /// Android 13+ POST_NOTIFICATIONS: ask once per app run, the first
    /// time a session actually starts or media first plays (never on
    /// launch, never in a loop). Denied => silently no shade
    /// notification; the in-app timer/player is unaffected.
    pub(crate) fn ensure_permission(app: &AppHandle) -> bool {
        match app.studyflow_service().permission_state() {
            Ok(PermissionState::Granted) => true,
            Ok(PermissionState::Denied) => false,
            Ok(_) => {
                if PERMISSION_REQUESTED.swap(true, Ordering::Relaxed) {
                    return false;
                }
                matches!(
                    app.studyflow_service().request_permission(),
                    Ok(PermissionState::Granted)
                )
            }
            Err(_) => false,
        }
    }

    pub(crate) fn acknowledge(app: &AppHandle, actions: &[PendingAction]) {
        if actions.is_empty() {
            return;
        }
        let ids: Vec<String> = actions.iter().map(|action| action.id.clone()).collect();
        let _ = app.studyflow_service().acknowledge_actions(&ids);
    }

    pub fn sync(
        app: &AppHandle,
        payload: Option<&FocusNotificationPayload>,
    ) -> Result<String, String> {
        let Some(payload) = payload else {
            return app.studyflow_service().sync_focus(None);
        };
        if !ensure_permission(app) {
            return Ok("permission-denied".into());
        }
        let snapshot = FocusSnapshot {
            state: payload.state.clone(),
            title: payload.title.clone(),
            body: payload.body.clone(),
            mode: payload.mode.clone(),
            elapsed_seconds: payload.elapsed_seconds,
            remaining_seconds: payload.remaining_seconds,
            target_seconds: payload.target_seconds,
            chronometer_when_ms: payload.chronometer_when_ms,
            count_down: payload.count_down,
            actions: payload.actions.clone(),
            auto_restart: payload.auto_restart,
            session_id: payload.session_id.clone(),
        };
        app.studyflow_service().sync_focus(Some(&snapshot))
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
            target_seconds: 1500,
            chronometer_when_ms: Some(1_800_000_000_000),
            count_down: true,
            actions: actions.into_iter().map(str::to_string).collect(),
            auto_restart: false,
            session_id: Some("session-1".into()),
        }
    }

    fn pending(id: &str, action: &str) -> PendingAction {
        PendingAction {
            id: id.into(),
            action: action.into(),
            source: "notification".into(),
            timestamp_ms: 1_800_000_000_000,
            session_id: Some("session-1".into()),
        }
    }

    #[test]
    fn valid_payloads_pass() {
        assert!(payload("running", vec!["pause", "finish", "cancel"])
            .validate()
            .is_ok());
        assert!(payload("paused", vec!["resume", "finish", "cancel"])
            .validate()
            .is_ok());
        assert!(payload("complete", vec!["finish", "cancel"])
            .validate()
            .is_ok());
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
        let mut bad_target = payload("running", vec!["pause"]);
        bad_target.target_seconds = -1;
        assert!(bad_target.validate().is_err());
    }

    #[test]
    fn pending_queue_keeps_only_known_recent_actions_and_dedupes_by_id() {
        let queue = PendingFocusActions::default();
        queue.push(pending("1", "pause"));
        queue.push(pending("1", "pause"));
        queue.push(pending("2", "nonsense"));
        queue.push(pending("3", "media-toggle"));
        queue.push(pending("4", "complete"));
        let drained = queue.drain();
        assert_eq!(
            drained
                .iter()
                .map(|a| a.action.as_str())
                .collect::<Vec<_>>(),
            vec!["pause", "complete"]
        );
        assert!(queue.drain().is_empty());
    }
}
