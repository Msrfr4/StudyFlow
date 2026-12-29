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
// A small file can still declare enormous dimensions (a few-KB PNG at
// 100000x100000) and OOM the decoder; cap dimensions/pixels and check
// them from the file header before decoding where possible.
export const AVATAR_MAX_SOURCE_DIMENSION = 8192;
export const AVATAR_MAX_SOURCE_PIXELS = 40_000_000;

export function avatarDimensionsAllowed(width, height) {
  const w = Math.floor(Number(width));
  const h = Math.floor(Number(height));
  return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0
    && w <= AVATAR_MAX_SOURCE_DIMENSION && h <= AVATAR_MAX_SOURCE_DIMENSION
    && w * h <= AVATAR_MAX_SOURCE_PIXELS;
}

/**
 * Read pixel dimensions from a PNG/JPEG/WebP header without decoding.
 * Returns { width, height } or null when the header is not recognized
 * (caller then decodes and checks the decoded size instead).
 */
export function parseImageDimensions(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes ?? []);
  const u32be = (o) => (b[o] * 0x1000000) + ((b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]);
  const u16be = (o) => (b[o] << 8) | b[o + 1];
  const u24le = (o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
  const u32le = (o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const ascii = (o, n) => String.fromCharCode(...b.slice(o, o + n));
  // PNG: IHDR width/height are big-endian u32 at offset 16/20.
  if (b.length >= 24 && ascii(1, 3) === "PNG" && ascii(12, 4) === "IHDR") {
    return { width: u32be(16), height: u32be(20) };
  }
  // JPEG: walk segments to a Start-Of-Frame marker (C0-CF except C4/C8/CC).
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 <= b.length) {
      if (b[offset] !== 0xff) return null;
      const marker = b[offset + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: u16be(offset + 7), height: u16be(offset + 5) };
      }
      const length = u16be(offset + 2);
      if (length < 2) return null;
      offset += 2 + length;
    }
    return null;
  }
  // WebP: RIFF....WEBP then VP8X / VP8L / VP8 chunk.
  if (b.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    const chunk = ascii(12, 4);
    if (chunk === "VP8X") return { width: u24le(24) + 1, height: u24le(27) + 1 };
    if (chunk === "VP8L" && b[20] === 0x2f) {
      const bits = u32le(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8 " && b.length >= 30) {
      const w = (b[26] | (b[27] << 8)) & 0x3fff;
      const h = (b[28] | (b[29] << 8)) & 0x3fff;
      return { width: w, height: h };
    }
  }
  return null;
}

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
  if (!avatarDimensionsAllowed(w, h)) return null;
  const size = Math.min(w, h);
  return { x: Math.floor((w - size) / 2), y: Math.floor((h - size) / 2), size };
}
