import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BRANDING_ASSETS } from "./branding-data.mjs";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
for (const [name, b64] of Object.entries(BRANDING_ASSETS)) {
  if (!b64) continue;
  const dest = name.startsWith("../") ? join(root, name.slice(3)) : join(root, "docs/assets", name);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, Buffer.from(b64, "base64"));
  console.log("wrote", dest);
}
