// Decode bundled IBM Plex Sans Arabic (OFL 1.1) subset woff2 files into
// public/fonts/ so Vite copies them into dist/ and Tauri bundles them
// offline. Font data is base64 because push tooling is UTF-8-only;
// license/attribution in docs/FONT_LICENSE.md.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEIGHTS = [400, 500, 600, 700];
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "fonts");
await mkdir(outDir, { recursive: true });
for (const weight of WEIGHTS) {
  const { chunks } = await import(`./font-data-${weight}.mjs`);
  await writeFile(join(outDir, `ibm-plex-sans-arabic-${weight}.woff2`), Buffer.from(chunks.join(""), "base64"));
}
console.log(`fonts: wrote ${WEIGHTS.length} IBM Plex Sans Arabic weights to public/fonts/`);
