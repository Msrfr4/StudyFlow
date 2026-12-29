export const AVATAR_SIZE: number;
export const AVATAR_MAX_DATA_URL_LENGTH: number;
export const AVATAR_ACCEPT: string;
export const AVATAR_MIME_TYPES: string[];
export const AVATAR_MAX_SOURCE_BYTES: number;
export function isValidAvatarDataUrl(value: unknown): boolean;
export function sanitizeAvatar(value: unknown): string;
export function isAcceptedAvatarFile(file: { type?: string; name?: string; size?: number } | null | undefined): boolean;
export function centerCropRect(width: number, height: number): { x: number; y: number; size: number } | null;
