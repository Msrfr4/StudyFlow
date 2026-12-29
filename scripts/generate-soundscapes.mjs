// Decode the bundled soundscape loops into public/soundscapes/ so Vite
// copies them into dist/ and Tauri bundles them into the installer.
// Audio is base64 in per-profile data files because push tooling is
// UTF-8-only; sources/licenses are in docs/SOUNDSCAPE_CREDITS.md.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PROFILES = ["rain", "ocean", "forest", "soft-keys", "piano", "fireplace", "wind", "night"];
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "soundscapes");
await mkdir(outDir, { recursive: true });
for (const profile of PROFILES) {
  const { chunks } = await import(`./soundscape-data-${profile}.mjs`);
  await writeFile(join(outDir, `${profile}.opus`), Buffer.from(chunks.join(""), "base64"));
}
console.log(`soundscapes: wrote ${PROFILES.length} loops to public/soundscapes/`);
