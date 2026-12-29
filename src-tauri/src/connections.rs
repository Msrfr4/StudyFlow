use tauri_plugin_opener::OpenerExt;
use std::time::Duration;

const ALLOWED_EXTERNAL_HOSTS: [&str; 5] = [
    "music.youtube.com",
    "youtube.com",
    "www.youtube.com",
    "youtu.be",
    "calendar.google.com",
];

/// The only GitHub pages StudyFlow opens: its own Releases pages, for the
/// manual update check (Settings -> Updates). No other repository or
/// GitHub path is reachable through `open_external_url`.
const ALLOWED_GITHUB_RELEASE_PREFIX: &str = "/Msrfr4/StudyFlow/releases";


fn validate_external_url(url: &str) -> Result<String, String> {
    let reject = |why: &str| -> String {
        format!(
            "Refusing to open that link ({why}). StudyFlow only opens \
             YouTube, YouTube Music, Google Calendar, and its own GitHub \
             Releases pages."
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
        return Ok(url.to_string());
    }
    if host_lower == "github.com" {
        // Path is everything after the authority, minus query/fragment.
        let path = rest[authority_end..]
            .split(['?', '#'])
            .next()
            .unwrap_or("");
        let path = path.strip_suffix('/').unwrap_or(path);
        if path == ALLOWED_GITHUB_RELEASE_PREFIX
            || path
                .strip_prefix(ALLOWED_GITHUB_RELEASE_PREFIX)
                .is_some_and(|rest| rest.starts_with('/'))
        {
            return Ok(url.to_string());
        }
        return Err(reject("only StudyFlow Releases pages are allowed on GitHub"));
    }
    Err(reject("host is not on the allowlist"))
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


#[cfg(test)]
mod tests {
    use super::validate_external_url;

    #[test]
    fn studyflow_release_pages_open_but_other_github_paths_do_not() {
        for allowed in [
            "https://github.com/Msrfr4/StudyFlow/releases",
            "https://github.com/Msrfr4/StudyFlow/releases/",
            "https://github.com/Msrfr4/StudyFlow/releases/tag/v0.6.0",
            "https://github.com/Msrfr4/StudyFlow/releases/latest",
        ] {
            assert!(validate_external_url(allowed).is_ok(), "{allowed}");
        }
        for refused in [
            "https://github.com/Msrfr4/StudyFlow",
            "https://github.com/Msrfr4/StudyFlow/releases-malicious",
            "https://github.com/someone-else/StudyFlow/releases",
            "https://github.com/login",
            "http://github.com/Msrfr4/StudyFlow/releases",
            "https://github.com@evil.example/Msrfr4/StudyFlow/releases",
        ] {
            assert!(validate_external_url(refused).is_err(), "{refused}");
        }
    }

    #[test]
    fn existing_allowlist_is_unchanged() {
        assert!(validate_external_url("https://music.youtube.com/playlist?list=x").is_ok());
        assert!(validate_external_url("https://calendar.google.com/").is_ok());
        assert!(validate_external_url("https://evil.example/").is_err());
    }
}
