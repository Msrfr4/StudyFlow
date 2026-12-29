import {
  AVATAR_MAX_DATA_URL_LENGTH,
  AVATAR_SIZE,
  centerCropRect,
  isAcceptedAvatarFile,
  isValidAvatarDataUrl,
  avatarDimensionsAllowed,
  parseImageDimensions,
} from "../engine/profile-avatar.js";

/**
 * Turn a picked image file into the stored avatar: decode it, center-crop
 * to a square, resize to AVATAR_SIZE, and encode as WebP (JPEG where the
 * WebView cannot encode WebP). Quality/size step down until the data URL
 * fits the storage cap, so the setting (and backups carrying it) stay small.
 */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!isAcceptedAvatarFile(file)) {
    throw new Error("Choose a PNG, JPG, or WebP image (up to 20 MB).");
  }
  // Reject absurd dimensions from the header before the decoder
  // allocates for them; unrecognized headers fall through to the
  // post-decode check in centerCropRect.
  const header = parseImageDimensions(new Uint8Array(await file.arrayBuffer()));
  if (header && !avatarDimensionsAllowed(header.width, header.height)) {
    throw new Error("That image is too large in dimensions for a profile picture. Try a smaller one.");
  }
  const bitmap = await decodeImage(file);
  try {
    const crop = centerCropRect(bitmap.width, bitmap.height);
    if (!crop) throw new Error("That image is too large in dimensions for a profile picture. Try a smaller one.");
    for (const size of [AVATAR_SIZE, 192, 128]) {
      for (const quality of [0.85, 0.7, 0.55]) {
        const dataUrl = drawAvatar(bitmap, crop, size, quality);
        if (isValidAvatarDataUrl(dataUrl) && dataUrl.length <= AVATAR_MAX_DATA_URL_LENGTH) {
          return dataUrl;
        }
      }
    }
    throw new Error("That image is too detailed to store as a profile picture. Try a simpler one.");
  } finally {
    if ("close" in bitmap) bitmap.close();
  }
}

async function decodeImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    try {
      return await createImageBitmap(file);
    } catch {
      // Fall through to the <img> decoder.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("That image could not be read. Try another one."));
      image.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawAvatar(
  source: ImageBitmap | HTMLImageElement,
  crop: { x: number; y: number; size: number },
  size: number,
  quality: number,
): string {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Profile pictures are not available in this browser view.");
  context.drawImage(source, crop.x, crop.y, crop.size, crop.size, 0, 0, size, size);
  const webp = canvas.toDataURL("image/webp", quality);
  // WebViews without WebP encoding silently return PNG instead.
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", quality);
}
