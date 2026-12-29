// In-app auto-update (Tauri updater plugin, signed artifacts from
// GitHub Releases latest.json). Check on launch at most once a day,
// prompt "Update now?", download + install inside the app, then relaunch.
// A version the user skips is not offered again on launch (manual check
// in Settings still shows it).

const LAST_CHECK_KEY = "studyflow-update-last-check";
const SKIPPED_KEY = "studyflow-update-skipped-version";
const DAY_MS = 24 * 60 * 60 * 1000;

export function shouldCheckOnLaunch(now = Date.now()): boolean {
  try {
    const last = Number(localStorage.getItem(LAST_CHECK_KEY) || 0);
    return !Number.isFinite(last) || now - last >= DAY_MS;
  } catch {
    return true;
  }
}

export function skippedVersion(): string | null {
  try { return localStorage.getItem(SKIPPED_KEY); } catch { return null; }
}

export function skipVersion(version: string) {
  try { localStorage.setItem(SKIPPED_KEY, version); } catch { /* ignore */ }
}

export interface AvailableUpdate {
  version: string;
  notes: string;
  downloadAndInstall: (onProgress: (pct: number | null) => void) => Promise<void>;
}

export async function checkAutoUpdate(manual = false): Promise<AvailableUpdate | null> {
  if (!manual && !shouldCheckOnLaunch()) return null;
  try { localStorage.setItem(LAST_CHECK_KEY, String(Date.now())); } catch { /* ignore */ }
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return null;
  if (!manual && skippedVersion() === update.version) return null;
  return {
    version: update.version,
    notes: update.body || "",
    downloadAndInstall: async (onProgress) => {
      let downloaded = 0;
      let total: number | undefined;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") total = event.data.contentLength;
        else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          onProgress(total ? Math.min(100, (downloaded / total) * 100) : null);
        } else if (event.event === "Finished") onProgress(100);
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}
