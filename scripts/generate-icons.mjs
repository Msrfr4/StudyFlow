// Regenerates StudyFlow app icons from the base64 artwork in
// scripts/logo-data.mjs. Runs on `npm install` (prepare) and at the start
// of `npm run build`, so CI builds (Windows NSIS + Android APK) always
// bundle the current logo even though binary icon files cannot travel
// through text-only snapshot pushes. Safe to run repeatedly; failures are
// non-fatal so a read-only checkout still builds with existing icons.
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ICON_FILES, MIPMAP_PNG } from "./logo-data.mjs";
import { patchAndroidNotificationIcons } from "./patch-android-notification.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

try {
  const iconsDir = join(root, "src-tauri", "icons");
  mkdirSync(iconsDir, { recursive: true });
  for (const [name, b64] of Object.entries(ICON_FILES)) {
    writeFileSync(join(iconsDir, name), Buffer.from(b64, "base64"));
  }

  // Android launcher icons: `tauri android init` generates mipmaps from
  // src-tauri/icons/icon.png, but if the generated project already exists
  // (local dev, or init ran before this script), refresh them directly.
  const resDir = join(root, "src-tauri", "gen", "android", "app", "src", "main", "res");
  if (existsSync(resDir)) {
    const mip = Buffer.from(MIPMAP_PNG, "base64");
    for (const density of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
      const dir = join(resDir, `mipmap-${density}`);
      mkdirSync(dir, { recursive: true });
      for (const name of ["ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"]) {
        writeFileSync(join(dir, name), mip);
      }
    }
  }
  // Notification icons: build runs after `tauri android init` in CI,
  // so install branded drawables into generated tree when present.
  if (existsSync(join(root, "src-tauri", "gen", "android"))) {
    patchAndroidNotificationIcons(root);
  }
} catch (error) {
  console.warn(`generate-icons: skipped (${error instanceof Error ? error.message : error})`);
}
