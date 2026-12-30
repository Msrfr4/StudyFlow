//! "Import audio from link": download a YouTube video's audio track into
//! My music with the bundled yt-dlp sidecar (fetched at build time by
//! scripts/fetch-ytdlp.mjs, SHA-256 pinned, declared as
//! bundle.externalBin "binaries/yt-dlp" in tauri.windows.conf.json). Main window
//! only. The URL is re-validated here — the frontend check is UX, this is
//! the boundary.
//!
//! Hardening: --ignore-config (a user yt-dlp config must not inject
//! options/commands), stdin closed, stderr drained on its own thread (a
//! chatty child cannot deadlock on a full pipe), bounded stdout lines on
//! a bounded channel, a hard timeout enforced through the final wait, a
//! one-at-a-time concurrency guard, and a uniquely created temp dir
//! removed on every exit path. There is deliberately no audio file-size
//! cap: the best available audio track is downloaded as-is.

use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

pub struct YoutubeImportState {
    child: Mutex<Option<Child>>,
    /// Generation of the currently admitted import (0 = none).
    active_generation: AtomicU64,
    /// Generation the user cancelled (0 = none). Cancellation is owned
    /// by generation: a rejected second import can never clear the
    /// first import's cancellation, and a stale cancel can never poison
    /// a later import.
    cancelled_generation: AtomicU64,
    next_generation: AtomicU64,
}

impl Default for YoutubeImportState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            active_generation: AtomicU64::new(0),
            cancelled_generation: AtomicU64::new(0),
            next_generation: AtomicU64::new(0),
        }
    }
}

/// Clears the concurrency flag on drop, including error paths.
struct RunningGuard<'a> {
    active_generation: &'a AtomicU64,
    generation: u64,
}
impl Drop for RunningGuard<'_> {
    fn drop(&mut self) {
        // Only clear if we still own the slot.
        let _ = self.active_generation.compare_exchange(
            self.generation, 0, Ordering::SeqCst, Ordering::SeqCst);
    }
}

impl YoutubeImportState {
    /// Admit one import, returning its generation token. A rejected
    /// second import touches no shared cancellation state.
    fn admit(&self) -> Result<u64, String> {
        // active_generation itself is the admission lock: CAS 0 -> token
        // is atomic, so there is no interval where an import is running
        // but its token is not yet visible to request_cancel.
        let generation = self.next_generation.fetch_add(1, Ordering::SeqCst) + 1;
        match self.active_generation.compare_exchange(
            0, generation, Ordering::SeqCst, Ordering::SeqCst) {
            Ok(_) => Ok(generation),
            Err(_) => Err("Another audio import is already running. Wait for it to finish or cancel it first.".into()),
        }
    }
    fn is_cancelled(&self, generation: u64) -> bool {
        generation != 0 && self.cancelled_generation.load(Ordering::SeqCst) == generation
    }
    /// Cancel the currently admitted import, if any. Returns true if a
    /// running import was marked cancelled.
    fn request_cancel(&self) -> bool {
        let generation = self.active_generation.load(Ordering::SeqCst);
        if generation == 0 { return false; }
        self.cancelled_generation.store(generation, Ordering::SeqCst);
        true
    }
}

/// Kill and reap a child on every failure path: dropping a Child handle
/// does not terminate the process.
fn kill_and_reap(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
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
    /// Base64 of the downloaded audio. No size cap is applied.
    pub base64: String,
}

const MAX_DURATION_SECONDS: f64 = 3.0 * 3600.0;
/// Past this the child is killed instead of hanging the import forever.
/// This is a time limit only; audio size itself is uncapped.
const IMPORT_TIMEOUT: Duration = Duration::from_secs(15 * 60);
/// Stdout lines are progress/metadata only; anything longer is truncated
/// (and the rest of that line discarded) rather than buffered unbounded.
const MAX_LINE_BYTES: usize = 8192;
const MAX_TITLE_CHARS: usize = 300;
static IMPORT_COUNTER: AtomicU64 = AtomicU64::new(0);

/// Extension -> (stored extension, MIME) for containers `ba` (best
/// audio) can produce. Unknown extensions are not audio we accept.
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

/// Lock the child slot, recovering from poisoning: a panicked holder must
/// not make the child unkillable for the rest of the session.
fn lock_child(state: &YoutubeImportState) -> MutexGuard<'_, Option<Child>> {
    state.child.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn kill_child(state: &YoutubeImportState) {
    // Take the child out and drop the lock before waiting, so a cancel
    // (sync command, main thread) never blocks the import's own lock
    // handling — and vice versa — while the process dies.
    let child = lock_child(state).take();
    if let Some(mut child) = child {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn find_downloaded_audio(dir: &Path) -> Option<(PathBuf, &'static str, &'static str)> {
    let mut best: Option<(u64, PathBuf, &'static str, &'static str)> = None;
    for entry in std::fs::read_dir(dir).ok()?.filter_map(|e| e.ok()) {
        // Regular files only: never follow a symlink out of the temp dir.
        match entry.file_type() {
            Ok(kind) if kind.is_file() => {}
            _ => continue,
        }
        let path = entry.path();
        let Some(ext) = path.extension().and_then(|x| x.to_str()) else { continue };
        let Some((extension, mime)) = audio_format(ext) else { continue };
        let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
        if size == 0 {
            continue;
        }
        if best.as_ref().map(|(s, ..)| size > *s).unwrap_or(true) {
            best = Some((size, path, extension, mime));
        }
    }
    best.map(|(_, path, extension, mime)| (path, extension, mime))
}

/// Create a fresh temp dir that did not exist before (create_dir fails
/// on an existing path, including a pre-planted symlink/junction at a
/// guessed name), retrying with a new suffix on collision.
fn create_temp_dir() -> Result<PathBuf, String> {
    for _ in 0..16 {
        let unique = IMPORT_COUNTER.fetch_add(1, Ordering::SeqCst);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let tmp = std::env::temp_dir()
            .join(format!("studyflow-yt-{}-{unique}-{nanos}", std::process::id()));
        match std::fs::create_dir(&tmp) {
            Ok(()) => return Ok(tmp),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Could not create a temporary download folder.".into())
}

/// Parse the `SFYT\t%(duration)s\t%(title)s` payload (marker after strip).
/// Duration comes first so a title containing tabs survives intact.
/// Non-finite/negative durations (live streams report NA) become None;
/// the title is stripped of control characters and length-capped.
fn parse_before_dl(rest: &str) -> (String, Option<f64>) {
    let mut parts = rest.splitn(2, '\t');
    let duration = parts
        .next()
        .and_then(|d| d.trim().parse::<f64>().ok())
        .filter(|d| d.is_finite() && *d >= 0.0);
    let raw: String = parts
        .next()
        .unwrap_or("")
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(MAX_TITLE_CHARS)
        .collect();
    let title = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    (title, duration)
}

/// Parse `duration<TAB>is_live<TAB>title` from the download metadata line.
/// The title may itself contain tabs, so only the first two fields split.
fn parse_download_metadata(rest: &str) -> (String, Option<f64>, bool) {
    let mut parts = rest.splitn(3, '\t');
    let duration = parts.next().unwrap_or("");
    let is_live = matches!(parts.next().unwrap_or("").trim(), "True" | "true" | "1");
    let title = parts.next().unwrap_or("");
    let (title, duration) = parse_before_dl(&format!("{duration}\t{title}"));
    (title, duration, is_live)
}

/// Specific reason when yt-dlp exits successfully but produced no audio.
/// Size is never the reason now: there is no file-size cap.
fn no_audio_error(duration: Option<f64>) -> String {
    if duration.is_some_and(|d| d > MAX_DURATION_SECONDS) {
        "That video is longer than 3 hours \u{2014} too long to import as music.".into()
    } else {
        "YouTube did not provide a downloadable audio track for that video.".into()
    }
}

/// Read one line, buffering at most `max` bytes of it and discarding the
/// remainder of an over-long line. Ok(None) at EOF with no bytes read.
fn next_bounded_line<R: BufRead>(reader: &mut R, max: usize) -> std::io::Result<Option<String>> {
    let mut out: Vec<u8> = Vec::new();
    let mut any = false;
    loop {
        let buf = reader.fill_buf()?;
        if buf.is_empty() {
            break;
        }
        any = true;
        let newline = buf.iter().position(|&b| b == b'\n');
        let content_len = newline.unwrap_or(buf.len());
        if out.len() < max {
            let take = (max - out.len()).min(content_len);
            out.extend_from_slice(&buf[..take]);
        }
        reader.consume(content_len + usize::from(newline.is_some()));
        if newline.is_some() {
            break;
        }
    }
    if !any {
        return Ok(None);
    }
    while out.last() == Some(&b'\r') {
        out.pop();
    }
    Ok(Some(String::from_utf8_lossy(&out).into_owned()))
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

/// Candidate sidecar locations, best first.
///
/// Packaged: Tauri's externalBin installs the sidecar beside the app
/// executable with the target-triple suffix stripped — `yt-dlp.exe` on
/// Windows. Dev: `tauri dev` does not copy externalBin next to the debug
/// exe, so fall back to where scripts/fetch-ytdlp.mjs actually puts the
/// fetched file (`src-tauri/binaries/yt-dlp-<triple>.exe`), reached via
/// the resource dir or, in debug builds only, the compile-time manifest
/// dir. The manifest path is never trusted in a release build (it points
/// at the build machine's checkout).
fn sidecar_candidates(
    exe_dir: Option<&Path>,
    resource_dir: Option<&Path>,
    manifest_dir: Option<&Path>,
) -> Vec<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    let mut push = |path: PathBuf| {
        if !candidates.contains(&path) {
            candidates.push(path);
        }
    };
    if let Some(dir) = exe_dir {
        push(dir.join("yt-dlp.exe"));
        push(dir.join("yt-dlp"));
    }
    for base in [resource_dir, manifest_dir].into_iter().flatten() {
        let binaries = base.join("binaries");
        push(binaries.join("yt-dlp-x86_64-pc-windows-msvc.exe"));
        push(binaries.join("yt-dlp.exe"));
        push(binaries.join("yt-dlp"));
    }
    candidates
}

/// A usable sidecar is a non-empty regular file. The empty placeholders
/// scripts/fetch-ytdlp.mjs drops for non-Windows/Android builds (so
/// externalBin config validation passes there) are rejected here, as are
/// directories squatting on the name.
fn usable_sidecar(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else { return false };
    if !meta.is_file() || meta.len() == 0 {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o111 == 0 {
            return false;
        }
    }
    true
}

fn ytdlp_path(app: &AppHandle) -> Result<PathBuf, String> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|exe| exe.parent().map(Path::to_path_buf));
    let resource_dir = app.path().resource_dir().ok();
    #[cfg(debug_assertions)]
    let manifest_dir = Some(PathBuf::from(env!("CARGO_MANIFEST_DIR")));
    #[cfg(not(debug_assertions))]
    let manifest_dir: Option<PathBuf> = None;
    sidecar_candidates(
        exe_dir.as_deref(),
        resource_dir.as_deref(),
        manifest_dir.as_deref(),
    )
    .into_iter()
    .find(|candidate| usable_sidecar(candidate))
    .ok_or_else(|| {
        "The bundled downloader is missing from this build. Reinstall StudyFlow to restore it."
            .to_string()
    })
}


#[derive(Serialize)]
pub struct YoutubeMetadata {
    pub title: String,
    pub duration_seconds: Option<f64>,
}

/// Fetch title/duration only (no download) so the UI can ask the user
/// what to name the track, prefilled with the real video title.
#[tauri::command]
pub async fn youtube_video_metadata(
    app: AppHandle,
    window: tauri::Window,
    url: String,
) -> Result<YoutubeMetadata, String> {
    if !crate::main_window_only(window.label()) {
        return Err("Audio import is only available in the main window.".into());
    }
    let watch = canonical_watch_url(&url)?;
    let ytdlp = ytdlp_path(&app)?;
    let mut cmd = Command::new(&ytdlp);
    cmd.args([
        "--ignore-config", "--no-cache-dir", "--no-playlist", "--no-warnings",
        "--socket-timeout", "30", "--simulate",
        "--print", "SFYT\t%(duration)s\t%(title)s",
    ])
    .arg(&watch)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::null())
    .env_remove("PYTHONHOME").env_remove("PYTHONPATH").env_remove("PYTHONSTARTUP");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let output = tauri::async_runtime::spawn_blocking(move || cmd.output())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| format!("Could not start the downloader: {e}"))?;
    if !output.status.success() {
        return Err("Could not read that video. It may be private, age-restricted, or unavailable in your region.".into());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("SFYT\t") {
            let (title, duration) = parse_before_dl(rest);
            if !title.is_empty() {
                return Ok(YoutubeMetadata { title, duration_seconds: duration });
            }
        }
    }
    Err("Could not read that video's title.".into())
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
    // One import at a time, owned by a generation token: a rejected
    // second call must not reset the first import's cancellation.
    let generation = state.admit()?;
    let _running = RunningGuard {
        active_generation: &state.active_generation,
        generation,
    };
    if state.is_cancelled(generation) {
        return Err("Import cancelled.".into());
    }
    let watch = canonical_watch_url(&url)?;
    let ytdlp = ytdlp_path(&app)?;
    let tmp = create_temp_dir()?;
    let _tmp_guard = TempDirGuard(tmp.clone());
    let out_template = tmp.join("audio.%(ext)s");

    let mut cmd = Command::new(&ytdlp);
    cmd.args([
        // A user-level yt-dlp config could add exec/output options; the
        // bundled downloader runs with exactly these arguments.
        "--ignore-config",
        "--no-cache-dir",
        "--no-playlist",
        "--no-warnings",
        "--newline",
        // Best available audio quality, with no file-size cap. Duration
        // and live-stream checks happen from the metadata line below so
        // failures can say exactly why instead of yt-dlp silently
        // skipping the download (the old --match-filter/--max-filesize
        // combination exited successfully with no file).
        "-f", "ba",
        "--socket-timeout", "30",
        "--retries", "3",
        "--fragment-retries", "3",
        // Duration first: titles may contain tabs (see parse_before_dl).
        "--progress",
        // WHEN prefix is not printed; marker is inside the template.
        "--print", "before_dl:SFYT\t%(duration)s\t%(is_live)s\t%(title)s",
        "-o",
    ])
    .arg(&out_template)
    .arg(&watch)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    // yt-dlp is a frozen Python app; a stray PYTHON* in the environment
    // must not redirect its interpreter/home.
    .env_remove("PYTHONHOME")
    .env_remove("PYTHONPATH")
    .env_remove("PYTHONSTARTUP");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    if state.is_cancelled(generation) {
        return Err("Import cancelled.".into());
    }
    let mut child = cmd.spawn().map_err(|e| format!("Could not start the downloader: {e}"))?;
    let stdout = match child.stdout.take() {
        Some(stdout) => stdout,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Downloader output unavailable.".into());
        }
    };
    let stderr = child.stderr.take();
    *lock_child(&state) = Some(child);
    if state.is_cancelled(generation) {
        kill_child(&state);
        return Err("Import cancelled.".into());
    }
    // Drain stderr continuously so the child can never block on a full
    // stderr pipe while we read stdout. Content is discarded: error
    // reporting stays generic rather than echoing URLs/paths back.
    if let Some(mut stderr) = stderr {
        std::thread::spawn(move || {
            let mut sink = [0u8; 8192];
            while let Ok(read) = stderr.read(&mut sink) {
                if read == 0 { break; }
            }
        });
    }
    // Stdout lines arrive over a bounded channel (backpressure instead
    // of unbounded buffering) so the wait can enforce timeout/cancel
    // instead of blocking forever on a silent child.
    let (line_tx, line_rx) = mpsc::sync_channel::<String>(64);
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            match next_bounded_line(&mut reader, MAX_LINE_BYTES) {
                Ok(Some(line)) => { if line_tx.send(line).is_err() { break; } }
                _ => break,
            }
        }
    });

    let deadline = Instant::now() + IMPORT_TIMEOUT;
    let mut title = String::new();
    let mut duration: Option<f64> = None;
    let mut failure: Option<String> = None;
    loop {
        if state.is_cancelled(generation) {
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
                if let Some(rest) = line.strip_prefix("SFYT\t") {
                    let (parsed_title, parsed_duration, is_live) = parse_download_metadata(rest);
                    title = parsed_title;
                    duration = parsed_duration;
                    if is_live {
                        failure = Some("That is a live stream, so it cannot be imported as music.".into());
                        break;
                    }
                    if let Some(d) = duration {
                        if d > MAX_DURATION_SECONDS {
                            failure = Some("That video is longer than 3 hours \u{2014} too long to import as music.".into());
                            break;
                        }
                    }
                } else if line.starts_with("[download]") {
                    if let Some(pct) = line.split_whitespace().nth(1)
                        .and_then(|p| p.trim_end_matches('%').parse::<f64>().ok())
                        .filter(|p| p.is_finite())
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

    // Stdout closed; the child may still be finishing (or hung). Wait
    // with the same deadline/cancel enforcement instead of a bare
    // wait(), and without holding the child lock.
    let mut child = match lock_child(&state).take() {
        Some(child) => child,
        None => return Err("Import cancelled.".into()),
    };
    let status = loop {
        if state.is_cancelled(generation) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Import cancelled.".into());
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err("The download timed out after 15 minutes and was stopped.".into());
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => {
                kill_and_reap(&mut child);
                return Err(e.to_string());
            }
        }
    };
    if state.is_cancelled(generation) {
        return Err("Import cancelled.".into());
    }
    if !status.success() {
        return Err("The download failed. The video may be private, age-restricted, or unavailable in your region.".into());
    }
    let (file, extension, mime_type) = find_downloaded_audio(&tmp).ok_or_else(|| {
        no_audio_error(duration)
    })?;
    // No size cap: read the complete best-quality audio file. The
    // frontend decodes the base64 in chunks before storing the Blob in
    // IndexedDB, whose own device-storage quota is the only limit.
    let bytes = std::fs::read(&file).map_err(|e| e.to_string())?;
    if bytes.is_empty() {
        return Err(no_audio_error(duration));
    }
    if title.is_empty() {
        title = "Untitled track".into();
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
    // Only the currently admitted generation can be cancelled; a stale
    // cancel must not poison the next import.
    if state.request_cancel() {
        kill_child(&state);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        audio_format, canonical_watch_url, create_temp_dir,
        find_downloaded_audio, next_bounded_line, no_audio_error, parse_before_dl,
        parse_download_metadata, sidecar_candidates,
        usable_sidecar, TempDirGuard, YoutubeImportState,
    };
    use std::io::Cursor;
    use std::path::Path;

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
    fn rejected_second_import_keeps_first_cancellation() {
        // Regression: cancel before spawn, then a second import arrives
        // and is rejected — it must not clear the first cancellation.
        let state = YoutubeImportState::default();
        let first = state.admit().unwrap();
        assert!(state.request_cancel());
        assert!(state.is_cancelled(first));
        assert!(state.admit().is_err(), "second import rejected while first runs");
        assert!(state.is_cancelled(first), "rejected import must not reset cancellation");
        // After the first import finishes, a new generation is not
        // poisoned by the old cancellation.
        state.active_generation.store(0, super::Ordering::SeqCst);
        let second = state.admit().unwrap();
        assert_ne!(first, second);
        assert!(!state.is_cancelled(second));
    }

    #[test]
    fn cancel_immediately_after_admit_is_never_lost() {
        // Regression (reviewer 8.4): admission is a CAS on
        // active_generation, so the token is visible the instant the
        // import is admitted — a cancel in that interval cannot see
        // generation 0 and be ignored. Hammer admit/cancel concurrently:
        // whenever admit wins, a following cancel must mark that token.
        use std::sync::Arc;
        for _ in 0..200 {
            let state = Arc::new(YoutubeImportState::default());
            let s2 = Arc::clone(&state);
            let canceller = std::thread::spawn(move || {
                // Spin until admission is visible, then cancel.
                while !s2.request_cancel() { std::hint::spin_loop(); }
            });
            let generation = state.admit().unwrap();
            canceller.join().unwrap();
            assert!(state.is_cancelled(generation),
                "cancel after admit must mark the admitted generation");
            // Concurrent second admit always rejected, token intact.
            assert!(state.admit().is_err());
            assert!(state.is_cancelled(generation));
        }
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

    #[test]
    fn sidecar_candidates_match_external_bin_layout() {
        // Packaged: beside the exe, triple suffix stripped by Tauri.
        // Dev: the fetched triple-suffixed name under binaries/.
        let candidates = sidecar_candidates(
            Some(Path::new("/app")),
            Some(Path::new("/res")),
            Some(Path::new("/src-tauri")),
        );
        assert_eq!(candidates[0], Path::new("/app").join("yt-dlp.exe"));
        assert_eq!(candidates[1], Path::new("/app").join("yt-dlp"));
        assert!(candidates.contains(
            &Path::new("/res").join("binaries").join("yt-dlp-x86_64-pc-windows-msvc.exe")
        ));
        assert!(candidates.contains(
            &Path::new("/src-tauri").join("binaries").join("yt-dlp-x86_64-pc-windows-msvc.exe")
        ));
        // No duplicates, exe dir wins over dev fallbacks.
        let mut deduped = candidates.clone();
        deduped.sort();
        deduped.dedup();
        assert_eq!(deduped.len(), candidates.len());
    }

    #[test]
    fn placeholder_sidecar_is_not_usable() {
        let tmp = create_temp_dir().unwrap();
        let _guard = TempDirGuard(tmp.clone());
        let empty = tmp.join("yt-dlp.exe");
        std::fs::write(&empty, b"").unwrap();
        assert!(!usable_sidecar(&empty), "empty placeholder must be rejected");
        assert!(!usable_sidecar(&tmp), "directory must be rejected");
        assert!(!usable_sidecar(&tmp.join("missing.exe")));
        let real = tmp.join("yt-dlp-real.exe");
        std::fs::write(&real, b"MZ....").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        assert!(usable_sidecar(&real));
    }

    #[test]
    fn before_dl_metadata_parsing() {
        let (title, duration) = parse_before_dl("212.5\tSong\tWith Tabs");
        assert_eq!(title, "Song With Tabs");
        assert_eq!(duration, Some(212.5));
        // Live/unknown duration and junk values never become NaN/negative.
        assert_eq!(parse_before_dl("NA\tLive").1, None);
        assert_eq!(parse_before_dl("nan\tX").1, None);
        assert_eq!(parse_before_dl("inf\tX").1, None);
        assert_eq!(parse_before_dl("-5\tX").1, None);
        // Control characters stripped, title capped.
        let (title, _) = parse_before_dl(&format!("10\tA\u{7}B{}", "x".repeat(500)));
        assert!(!title.contains('\u{7}'));
        assert_eq!(title.chars().count(), super::MAX_TITLE_CHARS);
    }

    #[test]
    fn bounded_lines_truncate_and_resync() {
        let data = format!("{}\nshort\r\nlast-no-newline", "a".repeat(100));
        let mut reader = Cursor::new(data.into_bytes());
        assert_eq!(next_bounded_line(&mut reader, 10).unwrap().unwrap(), "a".repeat(10));
        assert_eq!(next_bounded_line(&mut reader, 10).unwrap().unwrap(), "short");
        assert_eq!(next_bounded_line(&mut reader, 10).unwrap().unwrap(), "last-no-ne");
        assert_eq!(next_bounded_line(&mut reader, 10).unwrap(), None);
    }

    #[test]
    fn temp_dirs_are_unique_and_guarded() {
        let a = create_temp_dir().unwrap();
        let b = create_temp_dir().unwrap();
        assert_ne!(a, b);
        assert!(a.is_dir() && b.is_dir());
        drop(TempDirGuard(a.clone()));
        assert!(!a.exists());
        drop(TempDirGuard(b.clone()));
        assert!(!b.exists());
    }

    #[test]
    fn downloaded_audio_pick_ignores_partials_and_empty() {
        let tmp = create_temp_dir().unwrap();
        let _guard = TempDirGuard(tmp.clone());
        std::fs::write(tmp.join("audio.m4a.part"), b"partial-data").unwrap();
        std::fs::write(tmp.join("audio.webm"), b"").unwrap();
        assert!(find_downloaded_audio(&tmp).is_none());
        std::fs::write(tmp.join("audio.m4a"), b"12345").unwrap();
        let (file, ext, mime) = find_downloaded_audio(&tmp).unwrap();
        assert_eq!(file, tmp.join("audio.m4a"));
        assert_eq!((ext, mime), ("m4a", "audio/mp4"));
    }

    #[test]
    fn download_metadata_reports_live_and_duration() {
        assert_eq!(
            parse_download_metadata("5639\tFalse\tLong mix\tpart 1"),
            ("Long mix part 1".to_string(), Some(5639.0), false)
        );
        assert_eq!(
            parse_download_metadata("NA\tTrue\tLive now"),
            ("Live now".to_string(), None, true)
        );
        assert!(no_audio_error(Some(10801.0)).contains("longer than 3 hours"));
        assert!(no_audio_error(Some(5639.0)).contains("did not provide"));
        assert!(!no_audio_error(None).contains("60 MB"));
    }
}
