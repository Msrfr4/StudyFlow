//! Google sign-in for StudyFlow, implemented entirely in Rust.
//!
//! Flow: OAuth 2.0 Authorization Code + PKCE (S256) for a desktop public
//! client, exactly as Google recommends for installed apps:
//!   1. Generate a PKCE verifier/challenge and a random `state`.
//!   2. Bind a loopback listener on an ephemeral port (127.0.0.1:0) and use
//!      `http://127.0.0.1:{port}/` as the redirect URI.
//!   3. Open Google's authorization page in the system browser.
//!   4. Accept the single loopback callback, validate `state`, read `code`.
//!   5. Exchange the code at Google's token endpoint (no client secret: a
//!      desktop app is a public client and PKCE is the proof), then fetch
//!      the profile from the OpenID Connect userinfo endpoint.
//!   6. Persist ONLY the profile (+ the user's own Client ID) to
//!      `google_profile.json` in the app data dir. Access/refresh tokens are
//!      never stored, never logged, and dropped as soon as the profile is
//!      fetched. StudyFlow is offline-first; this connection only personalises
//!      the profile header and gates nothing locally.
//!
//! Scopes are exactly `openid email profile` — no Drive/Calendar access.
//!
//! Platform note: the loopback-redirect flow above is desktop-only. On
//! Android/iOS `google_connect` returns a clear "desktop-only for now"
//! error instead of attempting it (a mobile flow would need a custom-scheme
//! / App Links redirect and a native OAuth client). The other commands —
//! `google_connection_status`, `google_disconnect`, `open_external_url`
//! (via tauri-plugin-opener) and `check_connectivity` — work on mobile.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::Manager;
use tauri_plugin_opener::OpenerExt;

const AUTH_ENDPOINT: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const USERINFO_ENDPOINT: &str = "https://openidconnect.googleapis.com/v1/userinfo";
const SCOPES: &str = "openid email profile";
const PROFILE_FILE: &str = "google_profile.json";
const CALLBACK_TIMEOUT: Duration = Duration::from_secs(180);
const HTTP_TIMEOUT: Duration = Duration::from_secs(15);

/// Hosts the frontend may ask us to open in the system browser. Exact host
/// match, https only — see `validate_external_url`.
const ALLOWED_EXTERNAL_HOSTS: [&str; 7] = [
    "music.youtube.com",
    "youtube.com",
    "www.youtube.com",
    "youtu.be",
    "calendar.google.com",
    "console.cloud.google.com",
    "accounts.google.com",
];

/// The connected Google profile as exposed to the frontend (camelCase JSON).
/// `connected_at` is epoch milliseconds, matching every other timestamp in
/// the app. No tokens ever appear here or on disk.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GoogleProfile {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub picture: Option<String>,
    /// Google account id (`sub` claim); serialised as `id` for the frontend.
    #[serde(rename = "id")]
    pub sub: String,
    pub connected_at: i64,
    pub client_id: String,
}

// ---------------------------------------------------------------------------
// PKCE + state (pure, unit-tested)
// ---------------------------------------------------------------------------

/// RFC 7636 unreserved characters allowed in a code verifier.
const VERIFIER_CHARSET: &[u8] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";

/// 64-char PKCE verifier from the OS CSPRNG. Rejection sampling
/// (accept bytes < 198 = 3*66) keeps every charset symbol equally likely.
fn generate_code_verifier() -> String {
    let mut out = String::with_capacity(64);
    let mut buf = [0u8; 64];
    while out.len() < 64 {
        OsRng.fill_bytes(&mut buf);
        for &b in buf.iter() {
            if b < 198 && out.len() < 64 {
                out.push(VERIFIER_CHARSET[(b % 66) as usize] as char);
            }
        }
    }
    out
}

/// S256 challenge: base64url-no-padding(SHA-256(verifier)).
fn code_challenge_s256(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    URL_SAFE_NO_PAD.encode(digest)
}

/// 32 random bytes, base64url-no-padding (43 chars).
fn generate_state() -> String {
    let mut buf = [0u8; 32];
    OsRng.fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

/// Length-aware constant-time-ish comparison for the state check.
fn ct_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    let mut diff = (a.len() ^ b.len()) as u32;
    for i in 0..a.len().max(b.len()) {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        diff |= (x ^ y) as u32;
    }
    diff == 0
}

// ---------------------------------------------------------------------------
// URL helpers (pure, unit-tested)
// ---------------------------------------------------------------------------

/// Percent-encode everything except RFC 3986 unreserved characters.
fn percent_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for &b in s.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

/// Form-style percent-decode (`+` means space). Err on malformed escapes or
/// non-UTF-8 output.
fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' => {
                let hex = s
                    .get(i + 1..i + 3)
                    .ok_or_else(|| "Malformed percent-encoding in callback URL.".to_string())?;
                let byte = u8::from_str_radix(hex, 16)
                    .map_err(|_| "Malformed percent-encoding in callback URL.".to_string())?;
                out.push(byte);
                i += 3;
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).map_err(|_| "Callback URL was not valid UTF-8.".to_string())
}

/// Loose Client ID sanity check so a pasted secret / API key / web-client ID
/// fails fast with a helpful message instead of a cryptic Google error page.
fn validate_client_id(client_id: &str) -> Result<String, String> {
    let id = client_id.trim();
    let hint = "Paste the Client ID of a \"Desktop app\" OAuth client from \
                Google Cloud Console (APIs & Services → Credentials). It looks like \
                1234567890-abc123.apps.googleusercontent.com — not the client secret.";
    if id.is_empty() {
        return Err(format!("No Google Client ID provided. {hint}"));
    }
    if id.chars().any(|c| c.is_whitespace()) {
        return Err(format!("That Client ID contains spaces. {hint}"));
    }
    let Some(prefix) = id.strip_suffix(".apps.googleusercontent.com") else {
        return Err(format!(
            "That does not look like a Google OAuth Client ID (it should end with \
             .apps.googleusercontent.com). {hint}"
        ));
    };
    if prefix.is_empty()
        || !prefix
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
    {
        return Err(format!("That Client ID looks malformed. {hint}"));
    }
    Ok(id.to_string())
}

fn build_authorization_url(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    challenge: &str,
) -> String {
    format!(
        "{AUTH_ENDPOINT}?client_id={}&redirect_uri={}&response_type=code&scope={}\
         &state={}&code_challenge={}&code_challenge_method=S256&prompt=select_account",
        percent_encode(client_id),
        percent_encode(redirect_uri),
        percent_encode(SCOPES),
        percent_encode(state),
        percent_encode(challenge),
    )
}

/// Allowlist check for `open_external_url`: https only, exact host match, no
/// userinfo, no non-standard port, no whitespace/backslash tricks. Returns
/// the URL unchanged on success.
fn validate_external_url(url: &str) -> Result<String, String> {
    let reject = |why: &str| -> String {
        format!(
            "Refusing to open that link ({why}). StudyFlow only opens \
             YouTube, YouTube Music, Google Calendar and Google account pages."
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

// ---------------------------------------------------------------------------
// Loopback callback (parsing is pure; the listener loop is thin I/O)
// ---------------------------------------------------------------------------

/// Extract the request target (path + query) from an HTTP request line, or
/// accept a bare target. Returns None for garbage.
fn request_target(request: &str) -> Option<&str> {
    let first_line = request.lines().next()?.trim();
    let mut parts = first_line.split_whitespace();
    match (parts.next(), parts.next()) {
        (Some(method), Some(target)) if method.chars().all(|c| c.is_ascii_uppercase()) => {
            Some(target)
        }
        (Some(target), None) if target.starts_with('/') => Some(target),
        _ => None,
    }
}

/// Parse the OAuth callback request and return the authorization code.
/// Validates `state` before trusting anything else in the query; maps the
/// `error` parameter (e.g. access_denied) to a useful message. Never echoes
/// the code back in an error.
fn parse_callback(request: &str, expected_state: &str) -> Result<String, String> {
    let target = request_target(request)
        .ok_or_else(|| "Received an unexpected request on the sign-in callback.".to_string())?;
    let query = target.split_once('?').map(|(_, q)| q).unwrap_or("");
    let mut code: Option<String> = None;
    let mut state: Option<String> = None;
    let mut error: Option<String> = None;
    let mut error_description: Option<String> = None;
    for pair in query.split('&').filter(|p| !p.is_empty()) {
        let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
        let value = percent_decode(value)?;
        match key {
            "code" if code.is_none() => code = Some(value),
            "state" if state.is_none() => state = Some(value),
            "error" if error.is_none() => error = Some(value),
            "error_description" if error_description.is_none() => error_description = Some(value),
            _ => {}
        }
    }

    let Some(state) = state else {
        return Err(
            "Google's sign-in response was missing its security token (state), \
             so it was rejected. Please try connecting again."
                .to_string(),
        );
    };
    if !ct_eq(&state, expected_state) {
        return Err(
            "Google's sign-in response did not match this sign-in attempt \
             (state mismatch), so it was rejected. Please try connecting again."
                .to_string(),
        );
    }

    if let Some(error) = error {
        return Err(match error.as_str() {
            "access_denied" => "Google sign-in was cancelled or access was denied. \
                 Nothing was connected; you can try again any time."
                .to_string(),
            other => {
                let detail = error_description
                    .filter(|d| !d.trim().is_empty())
                    .map(|d| format!(" ({d})"))
                    .unwrap_or_default();
                format!("Google sign-in failed: {other}{detail}. Please try again.")
            }
        });
    }

    match code {
        Some(code) if !code.trim().is_empty() => Ok(code),
        _ => Err(
            "Google's sign-in response did not include an authorization code. \
             Please try connecting again."
                .to_string(),
        ),
    }
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn callback_page(title: &str, message: &str) -> String {
    format!(
        "<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">\
         <title>{title} — StudyFlow</title>\
         <style>body{{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;\
         background:#0f1420;color:#e8ecf4;display:flex;align-items:center;\
         justify-content:center;min-height:100vh;margin:0}}\
         .card{{max-width:420px;padding:40px 36px;text-align:center;\
         background:#171e2e;border:1px solid #26314a;border-radius:16px}}\
         h1{{font-size:22px;margin:0 0 12px}}p{{color:#a7b2c8;line-height:1.55;margin:0}}\
         </style></head><body><div class=\"card\"><h1>{title}</h1><p>{message}</p>\
         </div></body></html>",
        title = html_escape(title),
        message = html_escape(message),
    )
}

fn write_http_response(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n\
         Content-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn read_http_request(stream: &mut TcpStream) -> String {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = Vec::with_capacity(4096);
    let mut chunk = [0u8; 2048];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&chunk[..n]);
                if buf.windows(4).any(|w| w == b"\r\n\r\n") || buf.len() >= 16_384 {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&buf).into_owned()
}

/// Wait for the single OAuth callback on an already-bound loopback listener.
/// Non-blocking accept loop with a hard deadline; the listener is dropped
/// (closed) on every exit path. Empty speculative connections and favicon
/// requests are answered/ignored so the one real callback still lands.
fn wait_for_callback(
    listener: TcpListener,
    expected_state: &str,
    timeout: Duration,
) -> Result<String, String> {
    listener
        .set_nonblocking(true)
        .map_err(|e| format!("Could not listen for Google's sign-in response: {e}"))?;
    let deadline = Instant::now() + timeout;
    loop {
        match listener.accept() {
            Ok((mut stream, _addr)) => {
                let request = read_http_request(&mut stream);
                if request.trim().is_empty() {
                    continue; // browser pre-connect; keep waiting for the callback
                }
                if let Some(target) = request_target(&request) {
                    if target == "/favicon.ico" || target.starts_with("/favicon.ico?") {
                        write_http_response(&mut stream, "204 No Content", "");
                        continue;
                    }
                }
                return match parse_callback(&request, expected_state) {
                    Ok(code) => {
                        write_http_response(
                            &mut stream,
                            "200 OK",
                            &callback_page(
                                "You're connected",
                                "Google sign-in succeeded. You can close this tab \
                                 and return to StudyFlow.",
                            ),
                        );
                        Ok(code)
                    }
                    Err(message) => {
                        write_http_response(
                            &mut stream,
                            "400 Bad Request",
                            &callback_page(
                                "Sign-in didn't finish",
                                "Something went wrong completing Google sign-in. \
                                 You can close this tab and try again from StudyFlow.",
                            ),
                        );
                        Err(message)
                    }
                };
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if Instant::now() >= deadline {
                    return Err("Timed out waiting for Google sign-in (3 minutes). \
                         If a browser tab is still open, finish or close it, \
                         then try connecting again."
                        .to_string());
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(e) => {
                return Err(format!(
                    "Could not listen for Google's sign-in response: {e}"
                ));
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Token exchange + userinfo (network; secrets never logged or persisted)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
}

#[derive(Deserialize)]
struct GoogleErrorResponse {
    #[serde(default)]
    error: Option<String>,
    #[serde(default)]
    error_description: Option<String>,
}

#[derive(Deserialize)]
struct UserInfo {
    sub: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    picture: Option<String>,
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(HTTP_TIMEOUT)
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|_| "Could not initialise the network client for Google sign-in.".to_string())
}

/// Turn a non-2xx Google response into a useful message using only Google's
/// error code/description — never the raw body, never request secrets.
async fn google_http_error(response: reqwest::Response, step: &str) -> String {
    let status = response.status();
    let parsed = response.json::<GoogleErrorResponse>().await.ok();
    let detail = parsed.and_then(|e| {
        let code = e.error.unwrap_or_default();
        let desc = e.error_description.unwrap_or_default();
        let joined = [code, desc]
            .iter()
            .filter(|s| !s.trim().is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join(": ");
        if joined.is_empty() {
            None
        } else {
            Some(joined.chars().take(300).collect::<String>())
        }
    });
    match detail {
        Some(detail) => format!("Google {step} failed ({status}): {detail}"),
        None => format!("Google {step} failed ({status}). Please try again."),
    }
}

async fn exchange_code_and_fetch_profile(
    client_id: &str,
    code: &str,
    redirect_uri: &str,
    code_verifier: &str,
) -> Result<GoogleProfile, String> {
    let client = http_client()?;

    // Public desktop client: no client_secret, PKCE verifier is the proof.
    let token_response = client
        .post(TOKEN_ENDPOINT)
        .form(&[
            ("code", code),
            ("client_id", client_id),
            ("redirect_uri", redirect_uri),
            ("grant_type", "authorization_code"),
            ("code_verifier", code_verifier),
        ])
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Timed out talking to Google. Check your connection and try again.".to_string()
            } else {
                "Could not reach Google to finish sign-in. Check your connection and try again."
                    .to_string()
            }
        })?;
    if !token_response.status().is_success() {
        return Err(google_http_error(token_response, "sign-in").await);
    }
    let tokens: TokenResponse = token_response
        .json()
        .await
        .map_err(|_| "Google returned an unexpected sign-in response.".to_string())?;

    let userinfo_response = client
        .get(USERINFO_ENDPOINT)
        .bearer_auth(&tokens.access_token)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Timed out fetching your Google profile. Please try again.".to_string()
            } else {
                "Could not reach Google to fetch your profile. Please try again.".to_string()
            }
        })?;
    // The access token dies here: never stored, never logged.
    drop(tokens);
    if !userinfo_response.status().is_success() {
        return Err(google_http_error(userinfo_response, "profile fetch").await);
    }
    let info: UserInfo = userinfo_response
        .json()
        .await
        .map_err(|_| "Google returned an unexpected profile response.".to_string())?;
    if info.sub.trim().is_empty() {
        return Err("Google profile response was missing the account id (sub).".to_string());
    }

    Ok(GoogleProfile {
        name: info.name,
        email: info.email,
        picture: info.picture,
        sub: info.sub,
        connected_at: std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0),
        client_id: client_id.to_string(),
    })
}

// ---------------------------------------------------------------------------
// Profile storage (profile + client_id only — no tokens, ever)
// ---------------------------------------------------------------------------

fn profile_path(data_dir: &Path) -> PathBuf {
    data_dir.join(PROFILE_FILE)
}

fn save_profile(data_dir: &Path, profile: &GoogleProfile) -> Result<(), String> {
    std::fs::create_dir_all(data_dir)
        .map_err(|e| format!("Could not create the app data folder: {e}"))?;
    let json = serde_json::to_string_pretty(profile)
        .map_err(|e| format!("Could not serialise the Google profile: {e}"))?;
    // Write-then-rename so a crash mid-write can't leave a corrupt profile.
    let tmp_path = data_dir.join(format!("{PROFILE_FILE}.tmp"));
    std::fs::write(&tmp_path, json)
        .map_err(|e| format!("Could not save the Google profile: {e}"))?;
    std::fs::rename(&tmp_path, profile_path(data_dir))
        .map_err(|e| format!("Could not save the Google profile: {e}"))
}

fn load_profile(data_dir: &Path) -> Result<Option<GoogleProfile>, String> {
    let path = profile_path(data_dir);
    let contents = match std::fs::read_to_string(&path) {
        Ok(contents) => contents,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Could not read the saved Google profile: {e}")),
    };
    let profile: GoogleProfile = serde_json::from_str(&contents).map_err(|_| {
        "The saved Google profile is corrupted. Disconnect and connect again to fix it.".to_string()
    })?;
    Ok(Some(profile))
}

fn delete_profile(data_dir: &Path) -> Result<(), String> {
    match std::fs::remove_file(profile_path(data_dir)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("Could not remove the saved Google profile: {e}")),
    }
}

fn app_data_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app data directory: {e}"))
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

/// Run the full browser sign-in flow and persist the resulting profile.
/// Blocks (async) for up to 3 minutes while the user signs in.
///
/// Desktop only: the redirect target is a loopback listener, which mobile
/// browsers/app sandboxing cannot deliver back to the app. The mobile stub
/// below keeps the command registered (so the frontend gets a readable
/// error, not a missing-command failure) without pretending to sign in.
#[cfg(desktop)]
#[tauri::command]
pub async fn google_connect(
    app: tauri::AppHandle,
    client_id: String,
) -> Result<GoogleProfile, String> {
    let client_id = validate_client_id(&client_id)?;
    let data_dir = app_data_dir(&app)?;

    let verifier = generate_code_verifier();
    let challenge = code_challenge_s256(&verifier);
    let state = generate_state();

    // Bind first so the redirect URI carries the real ephemeral port.
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Could not open a local port for the Google sign-in callback: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("Could not read the local sign-in port: {e}"))?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/");

    let auth_url = build_authorization_url(&client_id, &redirect_uri, &state, &challenge);
    app.opener()
        .open_url(&auth_url, None::<&str>)
        .map_err(|e| format!("Could not open your browser for Google sign-in: {e}"))?;

    // The accept loop blocks; keep it off the async runtime's workers.
    let expected_state = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || {
        wait_for_callback(listener, &expected_state, CALLBACK_TIMEOUT)
    })
    .await
    .map_err(|_| "Google sign-in was interrupted. Please try again.".to_string())??;

    let profile =
        exchange_code_and_fetch_profile(&client_id, &code, &redirect_uri, &verifier).await?;
    save_profile(&data_dir, &profile)?;
    Ok(profile)
}

/// Mobile stub: same command name/signature as desktop, clear error.
/// `google_connection_status` / `google_disconnect` stay functional on
/// mobile (purely local file operations; status simply reports `None`
/// unless a profile file somehow exists).
#[cfg(mobile)]
#[tauri::command]
pub async fn google_connect(
    _app: tauri::AppHandle,
    _client_id: String,
) -> Result<GoogleProfile, String> {
    Err("Google sign-in is desktop-only for now. Connect your Google profile in StudyFlow on Windows; everything else in the app works on this device without it.".into())
}

/// Forget the connected profile. Nothing else is stored, so deleting the
/// profile file is a complete disconnect.
#[tauri::command]
pub fn google_disconnect(app: tauri::AppHandle) -> Result<(), String> {
    delete_profile(&app_data_dir(&app)?)
}

/// The saved profile, or None if Google was never connected (or was
/// disconnected). Purely local — no network, works offline.
#[tauri::command]
pub fn google_connection_status(app: tauri::AppHandle) -> Result<Option<GoogleProfile>, String> {
    load_profile(&app_data_dir(&app)?)
}

/// Open an allowlisted https link (YouTube / YouTube Music / Google
/// Calendar / Google account pages) in the system browser.
///
/// Goes through tauri-plugin-opener from Rust (works on desktop and
/// Android/iOS, unlike the `open` crate) after the same allowlist
/// validation as before. The frontend is granted no `opener:*` capability,
/// so this validated command remains the only way out to a browser.
#[tauri::command]
pub fn open_external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let url = validate_external_url(&url)?;
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| format!("Could not open that link in your browser: {e}"))
}

/// Connectivity probe for the frontend's online indicator: true only when
/// Google's generate_204 endpoint answers 204 within 4 seconds. Any error
/// (offline, DNS, timeout, non-204) is simply `false` — never an Err, and
/// nothing is logged.
#[tauri::command]
pub async fn check_connectivity() -> bool {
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc7636_test_vector() {
        // RFC 7636 Appendix B.
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            code_challenge_s256(verifier),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
    }

    #[test]
    fn verifier_is_64_unreserved_chars_and_unique() {
        let a = generate_code_verifier();
        let b = generate_code_verifier();
        assert_eq!(a.len(), 64);
        assert!(a.bytes().all(|c| VERIFIER_CHARSET.contains(&c)));
        assert_ne!(a, b);
        // Challenge is base64url-no-pad of a 32-byte digest: 43 chars.
        let challenge = code_challenge_s256(&a);
        assert_eq!(challenge.len(), 43);
        assert!(!challenge.contains(['+', '/', '=']));
    }

    #[test]
    fn state_is_43_chars_and_unique() {
        let states: Vec<String> = (0..64).map(|_| generate_state()).collect();
        for s in &states {
            assert_eq!(s.len(), 43); // 32 bytes, base64url, no padding
            assert!(s
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        }
        let mut deduped = states.clone();
        deduped.sort();
        deduped.dedup();
        assert_eq!(deduped.len(), states.len());
    }

    #[test]
    fn callback_success_parses_and_decodes_code() {
        let request = "GET /?state=abc123&code=4%2F0AX4XfWh%2Bxyz&scope=openid HTTP/1.1\r\n\
                       Host: 127.0.0.1\r\n\r\n";
        assert_eq!(parse_callback(request, "abc123").unwrap(), "4/0AX4XfWh+xyz");
    }

    #[test]
    fn callback_access_denied_is_friendly() {
        let request = "GET /?error=access_denied&state=abc123 HTTP/1.1\r\n\r\n";
        let err = parse_callback(request, "abc123").unwrap_err();
        assert!(err.contains("cancelled or access was denied"), "{err}");
    }

    #[test]
    fn callback_other_error_includes_description() {
        let request = "GET /?error=invalid_request&error_description=Missing+parameter&state=s1 HTTP/1.1\r\n\r\n";
        let err = parse_callback(request, "s1").unwrap_err();
        assert!(err.contains("invalid_request"), "{err}");
        assert!(err.contains("Missing parameter"), "{err}");
    }

    #[test]
    fn callback_missing_state_is_rejected() {
        let request = "GET /?code=secret-code HTTP/1.1\r\n\r\n";
        let err = parse_callback(request, "abc123").unwrap_err();
        assert!(err.contains("missing its security token"), "{err}");
        assert!(!err.contains("secret-code"), "error must not echo the code");
    }

    #[test]
    fn callback_state_mismatch_is_rejected() {
        let request = "GET /?code=secret-code&state=attacker-state HTTP/1.1\r\n\r\n";
        let err = parse_callback(request, "abc123").unwrap_err();
        assert!(err.contains("state mismatch"), "{err}");
        assert!(!err.contains("secret-code"), "error must not echo the code");
    }

    #[test]
    fn callback_without_code_or_error_is_rejected() {
        let request = "GET /?state=abc123 HTTP/1.1\r\n\r\n";
        let err = parse_callback(request, "abc123").unwrap_err();
        assert!(
            err.contains("did not include an authorization code"),
            "{err}"
        );
    }

    #[test]
    fn callback_garbage_is_rejected() {
        assert!(parse_callback("hello world", "abc123").is_err());
        assert!(parse_callback("", "abc123").is_err());
    }

    #[test]
    fn external_url_allowlist_accepts() {
        for url in [
            "https://music.youtube.com/watch?v=abc",
            "https://youtube.com/watch?v=abc",
            "https://www.youtube.com/watch?v=abc",
            "https://youtu.be/abc",
            "https://calendar.google.com/calendar/u/0/r",
            "https://console.cloud.google.com/apis/credentials",
            "https://accounts.google.com/signin",
            "HTTPS://YouTube.COM/watch?v=abc",
            "https://youtube.com:443/watch?v=abc",
        ] {
            assert!(validate_external_url(url).is_ok(), "{url}");
        }
    }

    #[test]
    fn external_url_allowlist_rejects() {
        for url in [
            "http://youtube.com/watch?v=abc",     // not https
            "https://m.youtube.com/watch?v=abc",  // subdomain not listed
            "https://youtube.com.evil.com/phish", // suffix trick
            "https://evil-youtube.com/",          // lookalike
            "https://youtube.com@evil.com/",      // userinfo trick
            "https://youtube.com:8443/",          // non-standard port
            "javascript:alert(1)",                // scheme trick
            "file:///etc/passwd",
            "https://google.com/",     // not on the list
            "https://youtube .com/",   // whitespace
            "https:\\\\youtube.com\\", // backslashes
            "",
        ] {
            assert!(validate_external_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn client_id_validation() {
        let good = "123456789012-abcDEF123-_xyz.apps.googleusercontent.com";
        assert_eq!(validate_client_id(good).unwrap(), good);
        assert_eq!(validate_client_id(&format!("  {good}  ")).unwrap(), good);
        for bad in [
            "",
            "   ",
            "GOCSPX-some-client-secret-value",
            "AIzaSySomeApiKeyValue",
            "123456789012-abc.apps.googleusercontent.com.evil.com",
            ".apps.googleusercontent.com",
            "has spaces.apps.googleusercontent.com",
        ] {
            assert!(validate_client_id(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn authorization_url_has_pkce_scopes_and_no_secret() {
        let url = build_authorization_url(
            "123-abc.apps.googleusercontent.com",
            "http://127.0.0.1:54321/",
            "state-xyz",
            "challenge-abc",
        );
        assert!(url.starts_with("https://accounts.google.com/o/oauth2/v2/auth?"));
        assert!(url.contains("response_type=code"));
        assert!(url.contains("scope=openid%20email%20profile"));
        assert!(url.contains("code_challenge=challenge-abc"));
        assert!(url.contains("code_challenge_method=S256"));
        assert!(url.contains("state=state-xyz"));
        assert!(url.contains("redirect_uri=http%3A%2F%2F127.0.0.1%3A54321%2F"));
        assert!(!url.contains("client_secret"));
    }

    #[test]
    fn profile_serialises_camel_case() {
        let profile = GoogleProfile {
            name: Some("Mohamed".into()),
            email: Some("m@example.com".into()),
            picture: Some("https://lh3.googleusercontent.com/a/x".into()),
            sub: "1234567890".into(),
            connected_at: 1_700_000_000_000,
            client_id: "123-abc.apps.googleusercontent.com".into(),
        };
        let json = serde_json::to_value(&profile).unwrap();
        assert_eq!(json["connectedAt"], 1_700_000_000_000_i64);
        assert_eq!(json["clientId"], "123-abc.apps.googleusercontent.com");
        assert_eq!(json["id"], "1234567890");
        assert!(json.get("sub").is_none());
        assert!(json.get("accessToken").is_none());
        assert!(json.get("refreshToken").is_none());
    }

    #[test]
    fn profile_storage_roundtrip_and_disconnect() {
        let dir = std::env::temp_dir().join(format!(
            "studyflow-oauth-test-{}-{}",
            std::process::id(),
            generate_state()
        ));
        // Nothing saved yet.
        assert_eq!(load_profile(&dir).unwrap(), None);
        delete_profile(&dir).unwrap(); // disconnect when absent is fine

        let profile = GoogleProfile {
            name: Some("Test User".into()),
            email: Some("test@example.com".into()),
            picture: None,
            sub: "sub-1".into(),
            connected_at: 42,
            client_id: "123-abc.apps.googleusercontent.com".into(),
        };
        save_profile(&dir, &profile).unwrap();
        assert_eq!(load_profile(&dir).unwrap(), Some(profile));

        // The file on disk must contain no token material.
        let on_disk = std::fs::read_to_string(profile_path(&dir)).unwrap();
        assert!(!on_disk.to_lowercase().contains("token"), "{on_disk}");

        delete_profile(&dir).unwrap();
        assert_eq!(load_profile(&dir).unwrap(), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn loopback_listener_serves_callback_page_and_returns_code() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = std::thread::spawn(move || {
            wait_for_callback(listener, "state-1", Duration::from_secs(10))
        });
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream
            .write_all(b"GET /?code=the-code&state=state-1 HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")
            .unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.contains("200 OK"), "{response}");
        assert!(response.contains("You're connected"), "{response}");
        assert_eq!(handle.join().unwrap().unwrap(), "the-code");
    }

    #[test]
    fn loopback_listener_times_out_without_callback() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let err = wait_for_callback(listener, "state-1", Duration::from_millis(150)).unwrap_err();
        assert!(err.contains("Timed out"), "{err}");
    }
}
