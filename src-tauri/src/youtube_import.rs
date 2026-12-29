//! "Import audio from link": download a YouTube video's audio track into
//! My music with the bundled yt-dlp sidecar (fetched at build time by
//! scripts/fetch-ytdlp.mjs, SHA-256 pinned). Main window only. The URL is
//! re-validated here — the frontend check is UX, this is the boundary.
//!
//! Hardening: --ignore-config (a user yt-dlp config must not inject
//! options/commands), stderr drained on its own thread (a chatty child
//! cannot deadlock on a full pipe), a hard timeout, a one-at-a-time
//! concurrency guard, and a temp dir removed on every exit path.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct YoutubeImportState {
    child: Mutex<Option<Child>>,
    running: AtomicBool,
    cancelled: AtomicBool,
}

impl Default for YoutubeImportState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            running: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
        }
    }
}

/// Clears the concurrency flag on drop, including error paths.
struct RunningGuard<'a>(&'a AtomicBool);
impl Drop for RunningGuard<'_> {
    fn drop(&mut self) { self.0.store(false, Ordering::SeqCst); }
}

/// Removes the temp download dir on every exit path.
struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
}

#[derive(Serialize)]
pub struct YoutubeAudio {
    pub title: String,
    pub duration_seconds: Option<f64>,
    /// Actual container yt-dlp produced ("m4a", "webm", "opus", ...):
    /// the frontend names/types the stored file from these, never assumes.
    pub extension: String,
    pub mime_type: String,
    /// Base64 of the downloaded audio (capped, see MAX_BYTES).
    pub base64: String,
}

const MAX_BYTES: u64 = 60 * 1024 * 1024;
const MAX_DURATION_SECONDS: f64 = 3.0 * 3600.0;
/// A 60 MB audio file on a slow link finishes well inside this; past it
/// the child is killed instead of hanging the import forever.
const IMPORT_TIMEOUT: Duration = Duration::from_secs(15 * 60);
static IMPORT_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Extension -> (stored extension, MIME) for containers `ba[ext=m4a]/ba`
/// can produce. Unknown extensions are not audio we accept.
pub fn audio_format(extension: &str) -> Option<(&'static str, &'static str)> {
    match extension.to_ascii_lowercase().as_str() {
        "m4a" | "mp4" => Some(("m4a", "audio/mp4")),
        "webm" => Some(("webm", "audio/webm")),
        "opus" => Some(("opus", "audio/opus")),
        "ogg" => Some(("ogg", "audio/ogg")),
        "mp3" => Some(("mp3", "audio/mpeg")),
        "aac" => Some(("aac", "audio/aac")),
        _ => None,
    }
}

fn kill_child(state: &YoutubeImportState) {
    if let Ok(mut slot) = state.child.lock() {
        if let Some(mut child) = slot.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn find_downloaded_audio(dir: &Path) -> Option<(PathBuf, &'static str, &'static str)> {
    let mut best: Option<(u64, PathBuf, &'static str, &'static str)> = None;
    for entry in std::fs::read_dir(dir).ok()?.filter_map(|e| e.ok()) {
        let path = entry.path();
        let Some(ext) = path.extension().and_then(|x| x.to_str()) else { continue };
        let Some((extension, mime)) = audio_format(ext) else { continue };
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        if best.as_ref().map(|(s, ..)| size > *s).unwrap_or(true) {
            best = Some((size, path, extension, mime));
        }
    }
    best.map(|(_, path, extension, mime)| (path, extension, mime))
}

fn valid_video_id(id: &str) -> bool {
    id.len() == 11 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Strict single-video YouTube URL -> canonical watch URL.
pub fn canonical_watch_url(input: &str) -> Result<String, String> {
    let url = url::Url::parse(input.trim()).map_err(|_| "Enter a valid YouTube link.".to_string())?;
    if url.scheme() != "https" || url.username() != "" || url.password().is_some() {
        return Err("Only https YouTube links are accepted.".into());
    }
    if let Some(port) = url.port() {
        if port != 443 {
            return Err("YouTube links on non-standard ports are not accepted.".into());
        }
    }
    let host = url.host_str().unwrap_or("");
    let id = match host {
        "youtu.be" => url.path_segments().and_then(|mut s| s.next()).map(str::to_string),
        "youtube.com" | "www.youtube.com" | "music.youtube.com" => {
            if url.path() == "/watch" {
                url.query_pairs().find(|(k, _)| k == "v").map(|(_, v)| v.into_owned())
            } else {
                let parts: Vec<&str> = url.path().split('/').collect();
                if parts.len() >= 3 && matches!(parts[1], "shorts" | "live" | "embed") {
                    Some(parts[2].to_string())
                } else {
                    None
                }
            }
        }
        _ => None,
    };
    match id {
        Some(id) if valid_video_id(&id) => Ok(format!("https://www.youtube.com/watch?v={id}")),
        _ => Err("Paste a link to a single YouTube video (playlists are not imported).".into()),
    }
}

fn ytdlp_path(app: &AppHandle) -> Result<PathBuf, String> {
    // Packaged: sidecar sits beside the app executable (externalBin).
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for name in ["yt-dlp.exe", "yt-dlp"] {
                let candidate = dir.join(name);
                if candidate.exists() {
                    return Ok(candidate);
                }
            }
        }
    }
    // Dev: fetched into src-tauri/binaries by scripts/fetch-ytdlp.mjs.
    if let Ok(resource) = app.path().resource_dir() {
        let candidate = resource.join("binaries").join("yt-dlp.exe");
        if candidate.exists() {
            return Ok(candidate);
        }
    }
    Err("The bundled downloader is missing from this build. Reinstall StudyFlow to restore it.".into())
}

#[tauri::command]
pub async fn import_youtube_audio(
    app: AppHandle,
    window: tauri::Window,
    state: State<'_, YoutubeImportState>,
    url: String,
) -> Result<YoutubeAudio, String> {
    if !crate::main_window_only(window.label()) {
        return Err("Audio import is only available in the main window.".into());
    }
    // One import at a time: a second call must not share/kill the first
    // call's child or temp dir.
    if state.running.swap(true, Ordering::SeqCst) {
        return Err("Another audio import is already running. Wait for it to finish or cancel it first.".into());
    }
    let _running = RunningGuard(&state.running);
    state.cancelled.store(false, Ordering::SeqCst);
    let watch = canonical_watch_url(&url)?;
    let ytdlp = ytdlp_path(&app)?;
    let unique = IMPORT_COUNTER.fetch_add(1, Ordering::SeqCst);
    let tmp = std::env::temp_dir().join(format!("studyflow-yt-{}-{unique}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let _tmp_guard = TempDirGuard(tmp.clone());
    let out_template = tmp.join("audio.%(ext)s");

    let mut cmd = Command::new(&ytdlp);
    cmd.args([
        // A user-level yt-dlp config could add exec/output options; the
        // bundled downloader runs with exactly these arguments.
        "--ignore-config",
        "--no-playlist",
        "--no-warnings",
        "--newline",
        "-f", "ba[ext=m4a]/ba",
        "--max-filesize", "60M",
        "--match-filter", "duration <= 10800",
        "--socket-timeout", "30",
        "--retries", "3",
        "--print", "before_dl:%(title)s\t%(duration)s",
        "-o",
    ])
    .arg(&out_template)
    .arg(&watch)
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().map_err(|e| format!("Could not start the downloader: {e}"))?;
    let stdout = child.stdout.take().ok_or("Downloader output unavailable.")?;
    let stderr = child.stderr.take();
    {
        let mut slot = state.child.lock().map_err(|_| "Import state unavailable.")?;
        *slot = Some(child);
    }
    // Drain stderr continuously so the child can never block on a full
    // stderr pipe while we read stdout.
    if let Some(mut stderr) = stderr {
        std::thread::spawn(move || {
            let mut sink = [0u8; 8192];
            while let Ok(read) = stderr.read(&mut sink) {
                if read == 0 { break; }
            }
        });
    }
    // Stdout lines arrive over a channel so the wait can enforce the
    // timeout/cancel instead of blocking forever on a silent child.
    let (line_tx, line_rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines() {
            match line {
                Ok(line) => { if line_tx.send(line).is_err() { break; } }
                Err(_) => break,
            }
        }
    });

    let deadline = Instant::now() + IMPORT_TIMEOUT;
    let mut title = String::new();
    let mut duration: Option<f64> = None;
    let mut failure: Option<String> = None;
    loop {
        if state.cancelled.load(Ordering::SeqCst) {
            failure = Some("Import cancelled.".into());
            break;
        }
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            failure = Some("The download timed out after 15 minutes and was stopped.".into());
            break;
        }
        match line_rx.recv_timeout(remaining.min(Duration::from_millis(500))) {
            Ok(line) => {
                if let Some(rest) = line.strip_prefix("before_dl:") {
                    let mut parts = rest.splitn(2, '\t');
                    title = parts.next().unwrap_or("").trim().to_string();
                    duration = parts.next().and_then(|d| d.trim().parse::<f64>().ok());
                    if let Some(d) = duration {
                        if d > MAX_DURATION_SECONDS {
                            failure = Some("That video is longer than 3 hours \u{2014} too long to import as music.".into());
                            break;
                        }
                    }
                } else if line.starts_with("[download]") {
                    if let Some(pct) = line.split_whitespace().nth(1)
                        .and_then(|p| p.trim_end_matches('%').parse::<f64>().ok())
                    {
                        let _ = app.emit("youtube-import-progress", pct.clamp(0.0, 100.0));
                    }
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
    if let Some(message) = failure {
        kill_child(&state);
        return Err(message);
    }

    let mut slot = state.child.lock().map_err(|_| "Import state unavailable.")?;
    let mut child = match slot.take() {
        Some(child) => child,
        None => return Err("Import cancelled.".into()),
    };
    let status = child.wait().map_err(|e| e.to_string())?;
    drop(slot);
    if state.cancelled.load(Ordering::SeqCst) {
        return Err("Import cancelled.".into());
    }
    if !status.success() {
        return Err("The download failed. The video may be private, age-restricted, or unavailable in your region.".into());
    }
    let (file, extension, mime_type) =
        find_downloaded_audio(&tmp).ok_or("No audio track was downloaded.")?;
    if std::fs::metadata(&file).map(|m| m.len()).unwrap_or(0) > MAX_BYTES {
        return Err("That audio is larger than 60 MB \u{2014} too large for My music.".into());
    }
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("That audio is larger than 60 MB \u{2014} too large for My music.".into());
    }
    if title.is_empty() {
        title = "YouTube audio".into();
    }
    Ok(YoutubeAudio {
        title,
        duration_seconds: duration,
        extension: extension.into(),
        mime_type: mime_type.into(),
        base64: STANDARD.encode(bytes),
    })
}

#[tauri::command]
pub fn cancel_youtube_import(
    window: tauri::Window,
    state: State<'_, YoutubeImportState>,
) -> Result<(), String> {
    if !crate::main_window_only(window.label()) {
        return Err("Audio import is only available in the main window.".into());
    }
    state.cancelled.store(true, Ordering::SeqCst);
    kill_child(&state);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{audio_format, canonical_watch_url};

    #[test]
    fn accepts_single_video_links() {
        assert_eq!(
            canonical_watch_url("https://youtu.be/dQw4w9WgXcQ?t=3").unwrap(),
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        );
        assert!(canonical_watch_url("https://music.youtube.com/watch?v=dQw4w9WgXcQ").is_ok());
        assert!(canonical_watch_url("https://www.youtube.com/shorts/dQw4w9WgXcQ").is_ok());
    }

    #[test]
    fn rejects_playlists_and_other_hosts() {
        assert!(canonical_watch_url("https://www.youtube.com/playlist?list=PL123").is_err());
        assert!(canonical_watch_url("https://evil.example/watch?v=dQw4w9WgXcQ").is_err());
        assert!(canonical_watch_url("http://www.youtube.com/watch?v=dQw4w9WgXcQ").is_err());
    }

    #[test]
    fn format_labelling_matches_actual_container() {
        assert_eq!(audio_format("m4a"), Some(("m4a", "audio/mp4")));
        assert_eq!(audio_format("webm"), Some(("webm", "audio/webm")));
        assert_eq!(audio_format("opus"), Some(("opus", "audio/opus")));
        assert_eq!(audio_format("WEBM"), Some(("webm", "audio/webm")));
        assert_eq!(audio_format("part"), None);
        assert_eq!(audio_format("exe"), None);
    }
}
