import test from "node:test";
import assert from "node:assert/strict";
import { ICON_FILES, MIPMAP_PNG } from "../scripts/logo-data.mjs";

// Tauri rejects RGB icons during the Android build
// ("icon .../icon.png is not RGBA"), so every embedded PNG must be
// PNG color type 6 (truecolor with alpha). Byte 25 of the file is the
// IHDR color type.
function pngColorType(base64) {
  const bytes = Buffer.from(base64, "base64");
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes[25];
}

test("all embedded icon PNGs are RGBA (color type 6)", () => {
  for (const [name, base64] of Object.entries(ICON_FILES)) {
    if (!name.endsWith(".png")) continue;
    assert.equal(pngColorType(base64), 6, `${name} must be RGBA`);
  }
  assert.equal(pngColorType(MIPMAP_PNG), 6, "Android mipmap must be RGBA");
});
