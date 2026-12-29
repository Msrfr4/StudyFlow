// In-app auto-update (Tauri updater plugin, signed artifacts from
// GitHub Releases latest.json). Check on launch at most once a day,
// prompt "Update now?", download + install inside the app with progress,
// then relaunch. Choosing "Later" only dismisses that prompt: the same
// version is offered again on a later launch (the once-a-day timestamp
// is the only throttle) and always from Settings. There is deliberately
// no permanent per-version skip.

import { shouldCheckForUpdateOnLaunch } from "../engine/update-check.js";

const LAST_CHECK_KEY = "studyflow-update-last-check";
// Legacy key from the old permanent-skip behavior; cleared on sight so a
// version skipped by an older build is offered again.
const LEGACY_SKIPPED_KEY = "studyflow-update-skipped-version";

export function shouldCheckOnLaunch(now = Date.now()): boolean {
  try {
    localStorage.removeItem(LEGACY_SKIPPED_KEY);
    return shouldCheckForUpdateOnLaunch(localStorage.getItem(LAST_CHECK_KEY), now);
  } catch {
    return true;
  }
}

export interface AvailableUpdate {
  version: string;
  notes: string;
  downloadAndInstall: (onProgress: (pct: number | null) => void) => Promise<void>;
}

export async function checkAutoUpdate(manual = false): Promise<AvailableUpdate | null> {
  if (!manual && !shouldCheckOnLaunch()) return null;
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  // Record the check only after it completes: an offline/failed attempt
  // must not suppress tomorrow's (or the next launch's) check.
  try { localStorage.setItem(LAST_CHECK_KEY, String(Date.now())); } catch { /* ignore */ }
  if (!update) return null;
  return {
    version: update.version,
    notes: update.body || "",
    downloadAndInstall: async (onProgress) => {
      let downloaded = 0;
      let total: number | undefined;
      onProgress(null);
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength;
          onProgress(total ? 0 : null);
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          onProgress(total ? Math.min(100, (downloaded / total) * 100) : null);
        } else if (event.event === "Finished") onProgress(100);
      });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    },
  };
}
