const COMMANDS: &[&str] = &[
    "sync_focus",
    "sync_media",
    "take_pending_actions",
    "acknowledge_actions",
    "register_listener",
    "remove_listener",
    "check_permissions",
    "request_permissions",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .try_build()
        .unwrap();
}
