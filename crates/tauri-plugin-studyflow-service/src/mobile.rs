//! Android bridge to the Kotlin `StudyFlowServicePlugin`
//! (namespace `com.studyflow.service`), mirroring the official
//! tauri-plugin-notification mobile skeleton.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::{
    ipc::{Channel as IpcChannel, InvokeResponseBody},
    plugin::{PermissionState, PluginApi, PluginHandle},
    AppHandle, Runtime,
};

use crate::{FocusSnapshot, MediaSnapshot, ServiceAction, StudyFlowService};

const PLUGIN_IDENTIFIER: &str = "com.studyflow.service";
/// Must match the `@TauriPlugin` permission alias in Kotlin.
const PERMISSION_ALIAS: &str = "notifications";
/// Plugin event carrying every background action (live + queue flush).
const ACTION_EVENT: &str = "serviceAction";

pub fn init<R: Runtime, C: serde::de::DeserializeOwned>(
    _app: &AppHandle<R>,
    api: PluginApi<R, C>,
) -> Result<StudyFlowService<R>, Box<dyn std::error::Error>> {
    let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "StudyFlowServicePlugin")?;
    Ok(StudyFlowService { handle })
}

#[derive(Serialize)]
struct SyncFocusArgs<'a> {
    payload: Option<&'a FocusSnapshot>,
}

#[derive(Serialize)]
struct SyncMediaArgs<'a> {
    payload: Option<&'a MediaSnapshot>,
}

#[derive(Deserialize)]
struct StatusResponse {
    status: String,
}

pub fn sync_focus<R: Runtime>(
    handle: &PluginHandle<R>,
    payload: Option<&FocusSnapshot>,
) -> Result<String, String> {
    handle
        .run_mobile_plugin::<StatusResponse>("syncFocus", SyncFocusArgs { payload })
        .map(|response| response.status)
        .map_err(|error| error.to_string())
}

pub fn sync_media<R: Runtime>(
    handle: &PluginHandle<R>,
    payload: Option<&MediaSnapshot>,
) -> Result<String, String> {
    handle
        .run_mobile_plugin::<StatusResponse>("syncMedia", SyncMediaArgs { payload })
        .map(|response| response.status)
        .map_err(|error| error.to_string())
}

#[derive(Deserialize)]
struct PermissionResponse {
    notifications: PermissionState,
}

pub fn permission_state<R: Runtime>(handle: &PluginHandle<R>) -> Result<PermissionState, String> {
    handle
        .run_mobile_plugin::<PermissionResponse>("checkPermissions", ())
        .map(|response| response.notifications)
        .map_err(|error| error.to_string())
}

pub fn request_permission<R: Runtime>(handle: &PluginHandle<R>) -> Result<PermissionState, String> {
    let mut args = HashMap::new();
    args.insert("permissions", vec![PERMISSION_ALIAS]);
    handle
        .run_mobile_plugin::<PermissionResponse>("requestPermissions", args)
        .map(|response| response.notifications)
        .map_err(|error| error.to_string())
}

pub fn on_action<R: Runtime, F>(handle: &PluginHandle<R>, handler: F) -> Result<(), String>
where
    F: Fn(ServiceAction) + Send + Sync + 'static,
{
    #[derive(Serialize)]
    struct RegisterListener {
        event: &'static str,
        handler: IpcChannel,
    }
    let channel = IpcChannel::new(move |body| {
        if let InvokeResponseBody::Json(payload) = body {
            if let Ok(action) = serde_json::from_str::<ServiceAction>(&payload) {
                handler(action);
            }
        }
        Ok(())
    });
    handle
        .run_mobile_plugin::<()>(
            "registerListener",
            RegisterListener {
                event: ACTION_EVENT,
                handler: channel,
            },
        )
        .map_err(|error| error.to_string())
}

pub fn take_pending_actions<R: Runtime>(
    handle: &PluginHandle<R>,
) -> Result<Vec<ServiceAction>, String> {
    handle
        .run_mobile_plugin::<Vec<ServiceAction>>("takePendingActions", ())
        .map_err(|error| error.to_string())
}

pub fn acknowledge_actions<R: Runtime>(
    handle: &PluginHandle<R>,
    ids: &[String],
) -> Result<(), String> {
    let mut args = HashMap::new();
    args.insert("ids", ids.to_vec());
    handle
        .run_mobile_plugin::<()>("acknowledgeActions", args)
        .map_err(|error| error.to_string())
}
