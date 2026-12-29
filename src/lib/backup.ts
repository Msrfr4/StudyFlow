import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { exportWorkspace } from "./db";

// Backup export goes through the native save dialog + filesystem write
// instead of a Blob/anchor download: Android WebViews often ignore blob
// downloads silently, so the old path could report nothing while writing
// no file at all. Success is only reported after the write resolves; a
// cancelled dialog is neither success nor error.
export type ExportResult = { status: "saved"; path: string } | { status: "cancelled" };

export async function exportBackupToFile(dateKey: string): Promise<ExportResult> {
  const backup = await exportWorkspace();
  const path = await save({
    defaultPath: `StudyFlow-backup-${dateKey}.json`,
    filters: [{ name: "StudyFlow backup", extensions: ["json"] }],
  });
  if (!path) return { status: "cancelled" };
  await writeTextFile(path, JSON.stringify(backup, null, 2));
  return { status: "saved", path };
}

/**
 * Encrypted export through the same native save dialog + write as the
 * plain export (a Blob/anchor download can silently write nothing in
 * some WebViews). Resolves "saved" only after the write completes.
 */
export async function exportEncryptedBackupToFile(
  envelopeJson: string,
  dateKey: string,
): Promise<ExportResult> {
  const path = await save({
    defaultPath: `StudyFlow-backup-encrypted-${dateKey}.json`,
    filters: [{ name: "StudyFlow encrypted backup", extensions: ["json"] }],
  });
  if (!path) return { status: "cancelled" };
  await writeTextFile(path, envelopeJson);
  return { status: "saved", path };
}

// Automatic rotating backups live in the app data folder (Rust command,
// newest seven kept). They protect against bad restores and bugs; they
// are deleted on uninstall, so they never replace a manual export.
export async function writeAutoBackup(): Promise<string> {
  const backup = await exportWorkspace();
  return invoke<string>("write_auto_backup", { backupJson: JSON.stringify(backup) });
}

const AUTO_BACKUP_DAY_KEY = "studyflow-last-auto-backup-day";

// Once per local day after startup. Failures are swallowed: an automatic
// backup must never block opening the app, and the next launch retries.
export async function maybeWriteDailyAutoBackup(dateKey: string): Promise<void> {
  try {
    if (localStorage.getItem(AUTO_BACKUP_DAY_KEY) === dateKey) return;
    await writeAutoBackup();
    localStorage.setItem(AUTO_BACKUP_DAY_KEY, dateKey);
  } catch {
    /* retried on next launch */
  }
}
