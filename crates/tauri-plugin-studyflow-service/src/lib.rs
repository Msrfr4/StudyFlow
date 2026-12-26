//! StudyFlow Android foreground service plugin.
//!
//! Owns the two ongoing shade notifications (focus timer id 7101, media
//! id 7102) natively so their buttons work **without opening the app**:
//! taps are explicit broadcasts to a manifest receiver, which applies the
//! change to the persisted Kotlin snapshot immediately (pause freeze,
//! resume anchor, finish/cancel removal, media state), enqueues a
//! durable timestamped action, and triggers a plugin event if a listener
//! exists. Rust routes those actions into the app's existing pending
//! queues / window events; JS remains the source of truth for saving.
//!
//! Driven from Rust only: no ACL permission is granted to the webview
//! (see permissions/default.toml). Desktop builds get a no-op stub; the
//! app only links this crate on Android anyway.

use serde::{Deserialize, Serialize};
use tauri::{
    plugin::{Builder, TauriPlugin},
    Manager, Runtime,
};

pub use tauri::plugin::PermissionState;

#[cfg(target_os = "android")]
mod mobile;

/// Focus-timer snapshot rendered by the foreground service.
/// Built by the pure JS logic in `src/engine/focus-notification.js` and
/// validated in the app's Rust layer before it reaches this crate.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusSnapshot {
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
    /// Whether a countdown reaching zero in the background should roll
    /// straight into the next session's chronometer (JS still saves the
    /// completed session when it next runs).
    #[serde(default)]
    pub auto_restart: bool,
    /// Logical session id, echoed back on shade actions so JS can reject
    /// a stale tap that belongs to a previous session.
    #[serde(default)]
    pub session_id: Option<String>,
}

/// Media (ambience / My music) snapshot rendered by the service.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshot {
    pub state: String,
    pub kind: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub subtitle: String,
    pub actions: Vec<String>,
}

/// One background action: a shade button, a MediaSession callback, or
/// the service's own completion tick. `id` is unique per enqueue so the
/// Rust/JS layers can dedupe the live event against the durable-queue
/// flush; `timestamp_ms` is when the user actually tapped, so JS can
/// freeze/anchor the timer at tap time rather than delivery time.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ServiceAction {
    pub id: String,
    pub action: String,
    pub source: String,
    pub timestamp_ms: i64,
    #[serde(default)]
    pub session_id: Option<String>,
}

impl ServiceAction {
    pub fn is_focus_action(&self) -> bool {
        matches!(
            self.action.as_str(),
            "pause" | "resume" | "finish" | "cancel" | "complete" | "tap"
        )
    }

    pub fn is_media_action(&self) -> bool {
        matches!(
            self.action.as_str(),
            "media-prev" | "media-toggle" | "media-next" | "media-stop"
        )
    }
}

/// Handle to the native service. On Android this wraps the Kotlin
/// plugin; elsewhere every method is a harmless no-op.
pub struct StudyFlowService<R: Runtime> {
    #[cfg(target_os = "android")]
    handle: tauri::plugin::PluginHandle<R>,
    #[cfg(not(target_os = "android"))]
    _marker: std::marker::PhantomData<fn() -> R>,
}

impl<R: Runtime> StudyFlowService<R> {
    #[cfg(not(target_os = "android"))]
    fn desktop() -> Self {
        Self {
            _marker: std::marker::PhantomData,
        }
    }

    /// Mirror the focus session into the service (`None` removes the
    /// timer notification and stops the service if no media remains).
    pub fn sync_focus(&self, payload: Option<&FocusSnapshot>) -> Result<String, String> {
        #[cfg(target_os = "android")]
        {
            mobile::sync_focus(&self.handle, payload)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = payload;
            Ok("unsupported".into())
        }
    }

    /// Mirror media playback into the service (`None` removes it).
    pub fn sync_media(&self, payload: Option<&MediaSnapshot>) -> Result<String, String> {
        #[cfg(target_os = "android")]
        {
            mobile::sync_media(&self.handle, payload)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = payload;
            Ok("unsupported".into())
        }
    }

    pub fn permission_state(&self) -> Result<PermissionState, String> {
        #[cfg(target_os = "android")]
        {
            mobile::permission_state(&self.handle)
        }
        #[cfg(not(target_os = "android"))]
        {
            Ok(PermissionState::Granted)
        }
    }

    pub fn request_permission(&self) -> Result<PermissionState, String> {
        #[cfg(target_os = "android")]
        {
            mobile::request_permission(&self.handle)
        }
        #[cfg(not(target_os = "android"))]
        {
            Ok(PermissionState::Granted)
        }
    }

    /// Register the background-action listener. Registering also flushes
    /// the durable Kotlin queue through the listener, so actions tapped
    /// while the process was dead are delivered here on cold start.
    pub fn on_action<F>(&self, handler: F) -> Result<(), String>
    where
        F: Fn(ServiceAction) + Send + Sync + 'static,
    {
        #[cfg(target_os = "android")]
        {
            mobile::on_action(&self.handle, handler)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = handler;
            Ok(())
        }
    }

    /// Durable actions not yet acknowledged (oldest first).
    pub fn take_pending_actions(&self) -> Result<Vec<ServiceAction>, String> {
        #[cfg(target_os = "android")]
        {
            mobile::take_pending_actions(&self.handle)
        }
        #[cfg(not(target_os = "android"))]
        {
            Ok(Vec::new())
        }
    }

    /// Drop acknowledged actions from the durable queue.
    pub fn acknowledge_actions(&self, ids: &[String]) -> Result<(), String> {
        #[cfg(target_os = "android")]
        {
            mobile::acknowledge_actions(&self.handle, ids)
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = ids;
            Ok(())
        }
    }
}

/// Access the service from an `AppHandle` / window (managed state).
pub trait StudyFlowServiceExt<R: Runtime> {
    fn studyflow_service(&self) -> &StudyFlowService<R>;
}

impl<R: Runtime, T: Manager<R>> StudyFlowServiceExt<R> for T {
    fn studyflow_service(&self) -> &StudyFlowService<R> {
        self.state::<StudyFlowService<R>>().inner()
    }
}

/// Initializes the plugin. No invoke handler is exposed to the webview.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("studyflow-service")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let service = mobile::init(app, api)?;
            #[cfg(not(target_os = "android"))]
            let service = {
                let _ = api;
                StudyFlowService::<R>::desktop()
            };
            app.manage(service);
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn action(name: &str) -> ServiceAction {
        ServiceAction {
            id: "1-1".into(),
            action: name.into(),
            source: "notification".into(),
            timestamp_ms: 1_800_000_000_000,
            session_id: None,
        }
    }

    #[test]
    fn actions_route_to_exactly_one_surface() {
        for name in ["pause", "resume", "finish", "cancel", "complete", "tap"] {
            assert!(action(name).is_focus_action(), "{name}");
            assert!(!action(name).is_media_action(), "{name}");
        }
        for name in ["media-prev", "media-toggle", "media-next", "media-stop"] {
            assert!(action(name).is_media_action(), "{name}");
            assert!(!action(name).is_focus_action(), "{name}");
        }
        assert!(!action("explode").is_focus_action());
        assert!(!action("explode").is_media_action());
    }

    #[test]
    fn focus_snapshot_defaults_keep_old_payloads_compatible() {
        // Payloads from before autoRestart/sessionId/targetSeconds existed.
        let snapshot: FocusSnapshot = serde_json::from_value(serde_json::json!({
            "state": "running", "title": "Physics", "body": "Pomodoro · focusing",
            "mode": "pomodoro", "elapsedSeconds": 60, "remainingSeconds": 1440,
            "chronometerWhenMs": 1800000000000i64, "countDown": true,
            "actions": ["pause", "finish", "cancel"]
        }))
        .unwrap();
        assert!(!snapshot.auto_restart);
        assert_eq!(snapshot.session_id, None);
        assert_eq!(snapshot.target_seconds, 0);
    }
}
