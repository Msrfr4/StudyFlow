fn main() {
    // The yt-dlp sidecar is declared in tauri.windows.conf.json and fetched
    // (SHA-256 verified) by scripts/fetch-ytdlp.mjs during `npm run build`,
    // which Tauri runs as beforeBuildCommand. But plain `cargo test` /
    // `cargo check` on Windows compile before that fetch ever runs, and
    // tauri_build validates that the externalBin file exists — a fresh
    // checkout failed CI with "resource path
    // `binaries/yt-dlp-x86_64-pc-windows-msvc.exe` doesn't exist".
    // Drop an empty placeholder so compilation passes; the fetch script
    // hash-checks the file and replaces a placeholder with the real binary
    // before bundling, and the runtime resolver refuses to spawn an
    // empty file.
    let target = std::env::var("TARGET").unwrap_or_default();
    if target.contains("windows") {
        let dir = std::path::Path::new("binaries");
        let _ = std::fs::create_dir_all(dir);
        let sidecar = dir.join(format!("yt-dlp-{target}.exe"));
        if !sidecar.exists() {
            let _ = std::fs::write(&sidecar, b"");
        }
    }
    tauri_build::build()
}
