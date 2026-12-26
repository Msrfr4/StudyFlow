/**
 * Verify the StudyFlow foreground-service plugin assets before the
 * Android build.
 *
 * History: this script used to copy branded notification drawables
 * into the CI-generated `gen/android` tree (tauri-plugin-notification
 * era). The custom `tauri-plugin-studyflow-service` crate now carries
 * its small icon in its own Android library `res/`, and its manifest
 * declares the service/receiver/permissions, so Tauri/Gradle merge
 * everything automatically — there is nothing to copy into generated
 * files, and the workflow step that runs this script needs no change.
 *
 * What remains is a loud failure if the plugin assets ever go missing
 * or lose a declaration, so CI cannot silently ship an APK whose
 * shade buttons do nothing. Idempotent; safe locally and in CI.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = ["crates", "tauri-plugin-studyflow-service"];

export const REQUIRED_PLUGIN_FILES = [
  [...PLUGIN_DIR, "android", "src", "main", "res", "drawable", "ic_stat_studyflow.xml"],
  [...PLUGIN_DIR, "android", "src", "main", "AndroidManifest.xml"],
  [...PLUGIN_DIR, "android", "build.gradle.kts"],
  [...PLUGIN_DIR, "src", "lib.rs"],
  [...PLUGIN_DIR, "src", "mobile.rs"],
];

const REQUIRED_MANIFEST_SNIPPETS = [
  "com.studyflow.service.StudyFlowForegroundService",
  "com.studyflow.service.NotificationActionReceiver",
  'android:foregroundServiceType="mediaPlayback|specialUse"',
  "android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
  'android:exported="false"',
];

export function verifyStudyFlowServicePlugin(rootDir) {
  const verified = [];
  for (const parts of REQUIRED_PLUGIN_FILES) {
    const file = join(rootDir, ...parts);
    if (!existsSync(file)) {
      throw new Error(
        `StudyFlow service plugin asset is missing: ${file} ` +
          "(crates/tauri-plugin-studyflow-service must ship its icon, " +
          "manifest and Kotlin sources; nothing is copied into gen/android anymore).",
      );
    }
    verified.push(file);
  }
  const manifest = readFileSync(
    join(rootDir, ...PLUGIN_DIR, "android", "src", "main", "AndroidManifest.xml"),
    "utf8",
  );
  for (const snippet of REQUIRED_MANIFEST_SNIPPETS) {
    if (!manifest.includes(snippet)) {
      throw new Error(
        `StudyFlow service plugin manifest lost a required declaration: ${snippet}`,
      );
    }
  }
  return verified;
}

/**
 * Backwards-compatible name: generate-icons.mjs and the Android
 * workflow still call this. It no longer patches generated files.
 */
export function patchAndroidNotificationIcons(rootDir) {
  return verifyStudyFlowServicePlugin(rootDir);
}

const isMain = process.argv[1]
  && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const verified = verifyStudyFlowServicePlugin(root);
  for (const file of verified) console.log(`service plugin asset ok -> ${file}`);
}
