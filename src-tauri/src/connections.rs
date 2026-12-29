use tauri_plugin_opener::OpenerExt;
use std::time::Duration;

const ALLOWED_EXTERNAL_HOSTS: [&str; 5] = [
    "music.youtube.com",
    "youtube.com",
    "www.youtube.com",
    "youtu.be",
    "calendar.google.com",
    
];


fn validate_external_url(url: &str) -> Result<String, String> {
    let reject = |why: &str| -> String {
        format!(
            "Refusing to open that link ({why}). StudyFlow only opens \
             YouTube, YouTube Music, Google Calendar and Google Calendar pages."
        )
    };
    let url = url.trim();
    if url.is_empty()
        || url
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return Err(reject("malformed URL"));
    }
    let Some(rest) = url
        .get(..8)
        .filter(|scheme| scheme.eq_ignore_ascii_case("https://"))
        .map(|_| &url[8..])
    else {
        return Err(reject("only https links are allowed"));
    };
    // Authority runs until the first path/query/fragment delimiter.
    let authority_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    if authority.is_empty() || authority.contains('@') {
        return Err(reject("malformed host"));
    }
    let host = match authority.rsplit_once(':') {
        Some((host, port)) => {
            if port != "443" {
                return Err(reject("non-standard port"));
            }
            host
        }
        None => authority,
    };
    let host_lower = host.to_ascii_lowercase();
    if ALLOWED_EXTERNAL_HOSTS.contains(&host_lower.as_str()) {
        Ok(url.to_string())
    } else {
        Err(reject("host is not on the allowlist"))
    }
}

#[tauri::command]
pub fn open_external_url(app: tauri::AppHandle, window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    // Main window only: mini windows never open external links.
    if window.label() != "main" {
        return Err("Not available in this window.".into());
    }
    let url = validate_external_url(&url)?;
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| format!("Could not open that link in your browser: {e}"))
}

/// Connectivity probe for the frontend's online indicator and the
/// translator's online-first attempt: true only when Google's
/// generate_204 endpoint answers 204 within 4 seconds. Any error
/// (offline, DNS, timeout, non-204) is simply `false` — never an Err, and
/// nothing is logged. The mini-translator may probe too; the mini-timer
/// never needs the network.
#[tauri::command]
pub async fn check_connectivity(window: tauri::WebviewWindow) -> bool {
    if !matches!(window.label(), "main" | "mini-translator") {
        return false;
    }
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
    else {
        return false;
    };
    match client
        .get("https://www.gstatic.com/generate_204")
        .send()
        .await
    {
        Ok(response) => response.status() == reqwest::StatusCode::NO_CONTENT,
        Err(_) => false,
    }
}

