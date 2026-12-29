// Profile picture rules (pure, testable).
//
// Storage decision: the avatar is center-cropped and resized to a small
// square (256x256 WebP, JPEG fallback) and kept as a data URL in the
// `profile_avatar` setting. At that size it is tens of KB, so it can ride
// along in workspace backups without bloat, needs no IndexedDB/async
// loading, and is available synchronously everywhere settings are (topbar,
// sidebar, dashboard, profile). Anything that is not a small raster data
// URL of an allowed type is rejected, so a corrupt/hand-edited backup can
// never inject markup or a huge blob through this setting.
export const AVATAR_SIZE = 256;
export const AVATAR_MAX_DATA_URL_LENGTH = 200_000; // ~150 KB binary ceiling
export const AVATAR_ACCEPT = "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
export const AVATAR_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const AVATAR_MAX_SOURCE_BYTES = 20 * 1024 * 1024;

const DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export function isValidAvatarDataUrl(value) {
  return typeof value === "string"
    && value.length > 0
    && value.length <= AVATAR_MAX_DATA_URL_LENGTH
    && DATA_URL_RE.test(value);
}

export function sanitizeAvatar(value) {
  return isValidAvatarDataUrl(value) ? value : "";
}

export function isAcceptedAvatarFile(file) {
  if (!file || typeof file !== "object") return false;
  if (typeof file.size === "number" && (file.size <= 0 || file.size > AVATAR_MAX_SOURCE_BYTES)) return false;
  if (AVATAR_MIME_TYPES.includes(file.type)) return true;
  // Some pickers report an empty type; fall back to the extension.
  return !file.type && /\.(png|jpe?g|webp)$/i.test(String(file.name || ""));
}

/** Largest centered square inside width x height (the crop we apply). */
export function centerCropRect(width, height) {
  const w = Math.floor(Number(width));
  const h = Math.floor(Number(height));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const size = Math.min(w, h);
  return { x: Math.floor((w - size) / 2), y: Math.floor((h - size) / 2), size };
}
