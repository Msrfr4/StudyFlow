export interface PreparedWorkspaceBackup {
  application: "StudyFlow";
  formatVersion: 1;
  exportedAt?: string;
  tables: Record<string, unknown[]>;
  [key: string]: unknown;
}
export const MAX_BACKUP_BYTES: number;
export function assertBackupFileSize(size: number): void;
export const REQUIRED_WORKSPACE_BACKUP_TABLES: readonly string[];
export const OPTIONAL_WORKSPACE_BACKUP_TABLES: readonly string[];
export const WORKSPACE_BACKUP_TABLES: readonly string[];
export function prepareWorkspaceBackupForRestore(backup: unknown): PreparedWorkspaceBackup;
export const SETTINGS_DEFAULTS: Record<string, string>;
export function sanitizeBackupSettings(rows: unknown[]): Record<string, unknown>[];
export const ENCRYPTED_BACKUP_FORMAT: string;
export function isEncryptedBackup(value: unknown): boolean;
