//! "Import audio from link": download a YouTube video's audio track into
//! My music with the bundled yt-dlp sidecar (fetched at build time by
//! scripts/fetch-ytdlp.mjs, SHA-256 pinned). Main window only. The URL is
//! re-validated here — the frontend check is UX, this is the boundary.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

pub struct YoutubeImportState {
    child: Mutex<Option<Child>>,
}

impl Default for YoutubeImportState {
    fn default() -> Self {
        Self { child: Mutex::new(None) }
    }
}

#[derive(Serialize)]
pub struct YoutubeAudio {
    pub title: String,
    pub duration_seconds: Option<f64>,
    /// Base64 of the downloaded .m4a (capped, see MAX_BYTES).
    pub base64: String,
}

const MAX_BYTES: u64 = 60 * 1024 * 1024;
const MAX_DURATION_SECONDS: f64 = 3.0 * 3600.0;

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
    let watch = canonical_watch_url(&url)?;
    let ytdlp = ytdlp_path(&app)?;
    let tmp = std::env::temp_dir().join(format!("studyflow-yt-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let out_template = tmp.join("audio.%(ext)s");

    let mut cmd = Command::new(&ytdlp);
    cmd.args([
        "--no-playlist",
        "--no-warnings",
        "--newline",
        "-f", "ba[ext=m4a]/ba",
        "--max-filesize", "60M",
        "--match-filter", "duration <= 10800",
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
    {
        let mut slot = state.child.lock().map_err(|_| "Import state unavailable.")?;
        *slot = Some(child);
    }

    let mut title = String::new();
    let mut duration: Option<f64> = None;
    for line in BufReader::new(stdout).lines() {
        let line = line.map_err(|e| e.to_string())?;
        if let Some(rest) = line.strip_prefix("before_dl:") {
            let mut parts = rest.splitn(2, '\t');
            title = parts.next().unwrap_or("").trim().to_string();
            duration = parts.next().and_then(|d| d.trim().parse::<f64>().ok());
            if let Some(d) = duration {
                if d > MAX_DURATION_SECONDS {
                    let _ = cancel_youtube_import(state.clone());
                    return Err("That video is longer than 3 hours — too long to import as music.".into());
                }
            }
        } else if line.starts_with("[download]") {
            if let Some(pct) = line
                .split_whitespace()
                .nth(1)
                .and_then(|p| p.trim_end_matches('%').parse::<f64>().ok())
            {
                let _ = app.emit("youtube-import-progress", pct.clamp(0.0, 100.0));
            }
        }
    }

    let mut slot = state.child.lock().map_err(|_| "Import state unavailable.")?;
    let mut child = slot.take().ok_or("Import was cancelled.")?;
    let status = child.wait().map_err(|e| e.to_string())?;
    drop(slot);
    if !status.success() {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err("The download failed. The video may be private, age-restricted, or unavailable in your region.".into());
    }
    let file = std::fs::read_dir(&tmp)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .find(|p| p.extension().map(|x| x == "m4a" || x == "webm" || x == "opus").unwrap_or(false))
        .ok_or("No audio track was downloaded.")?;
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    let _ = std::fs::remove_dir_all(&tmp);
    if bytes.len() as u64 > MAX_BYTES {
        return Err("That audio is larger than 60 MB — too large for My music.".into());
    }
    if title.is_empty() {
        title = "YouTube audio".into();
    }
    Ok(YoutubeAudio { title, duration_seconds: duration, base64: STANDARD.encode(bytes) })
}

#[tauri::command]
pub fn cancel_youtube_import(state: State<'_, YoutubeImportState>) -> Result<(), String> {
    let mut slot = state.child.lock().map_err(|_| "Import state unavailable.")?;
    if let Some(mut child) = slot.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::canonical_watch_url;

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
}
