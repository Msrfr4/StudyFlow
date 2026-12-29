import {
  CURRENT_APP_VERSION,
  LATEST_RELEASE_API_URL,
  evaluateLatestRelease,
} from "../engine/update-check.js";
import type { UpdateCheckResult } from "../engine/update-check.js";

// Manual, read-only update check against GitHub Releases for
// Msrfr4/StudyFlow. This only *asks* what the latest release is; it never
// downloads or installs anything. Installing stays a manual step from the
// release page the user opens themselves. The one network destination is
// api.github.com, allowlisted in the Tauri CSP connect-src.

export { CURRENT_APP_VERSION };
export type { UpdateCheckResult };

export async function checkForUpdates(): Promise<Exclude<UpdateCheckResult, { status: "invalid" }>> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10_000);
  let response: Response;
  try {
    response = await fetch(LATEST_RELEASE_API_URL, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error("The update check timed out. Check your connection and try again.");
    }
    throw new Error("Could not reach GitHub to check for updates. Check your connection and try again.");
  } finally {
    window.clearTimeout(timeout);
  }
  if (response.status === 404) {
    throw new Error("No StudyFlow release has been published on GitHub yet.");
  }
  if (response.status === 403 || response.status === 429) {
    throw new Error("GitHub rate-limited the update check. Wait a few minutes and try again.");
  }
  if (!response.ok) {
    throw new Error(`GitHub answered the update check with an error (${response.status}). Try again later.`);
  }
  const release: unknown = await response.json().catch(() => null);
  const result = evaluateLatestRelease(CURRENT_APP_VERSION, release);
  if (result.status === "invalid") {
    throw new Error("GitHub returned release information StudyFlow could not understand, so no update was assumed.");
  }
  return result;
}
