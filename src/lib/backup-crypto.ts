import { invoke } from "@tauri-apps/api/core";

// Thin wrappers over the Rust encrypted-backup commands
// (src-tauri/src/encrypted_backup.rs: AES-256-GCM + Argon2id).
// The password crosses to Rust in memory only; it is never stored in
// SQLite, localStorage, settings, or the backup file itself.

/** Encrypt a plain workspace backup object; returns the envelope JSON text to save. */
export async function encryptBackup(backup: unknown, password: string): Promise<string> {
  return invoke<string>("encrypt_backup", {
    plaintextJson: JSON.stringify(backup),
    password,
  });
}

/**
 * Decrypt an encrypted backup envelope back into the plain workspace
 * backup object, ready for the existing restoreWorkspace validation.
 * A wrong password and a tampered/damaged file fail identically.
 */
export async function decryptBackup(envelopeJson: string, password: string): Promise<unknown> {
  const plaintextJson = await invoke<string>("decrypt_backup", { envelopeJson, password });
  return JSON.parse(plaintextJson) as unknown;
}
