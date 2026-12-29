export const CURRENT_APP_VERSION: string;
export const STUDYFLOW_RELEASES_URL: string;
export const LATEST_RELEASE_API_URL: string;

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export type UpdateCheckResult =
  | { status: "invalid"; currentVersion: string | null }
  | {
      status: "update-available" | "up-to-date" | "ahead";
      currentVersion: string;
      latestVersion: string;
      releaseUrl: string;
      releaseName: string;
      publishedAt: string | null;
    };

export function parseVersion(input: unknown): ParsedVersion | null;
export function compareVersions(a: unknown, b: unknown): -1 | 0 | 1 | null;
export function formatVersion(parsed: ParsedVersion | null): string | null;
export function isTrustedReleaseUrl(input: unknown): boolean;
export function evaluateLatestRelease(
  currentVersion: string,
  release: unknown,
): UpdateCheckResult;
export const UPDATE_CHECK_INTERVAL_MS: number;
export function shouldCheckForUpdateOnLaunch(lastCheckAt: unknown, now?: number): boolean;
