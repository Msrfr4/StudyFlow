// Fetch the bundled offline-translation assets into public/bergamot/.
//
// The Bergamot model binaries (~51 MB gzipped) are too large to commit,
// so they are downloaded at build time instead: `npm run build` runs
// this script first, and Vite copies public/bergamot/ into dist/,
// where Tauri bundles it into the installer. public/bergamot/ is
// gitignored; everything here is pinned and SHA-256 verified, so a
// changed or corrupted download fails the build instead of shipping.
//
// Sources:
//   - Mozilla Firefox Translations models (MPL-2.0), Release
//     base-memory architecture, English <-> Arabic. Paths are pinned
//     from the registry at
//     https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json
//     (registry baseUrl has no trailing slash; the join below adds it).
//   - The Bergamot WASM worker from the pinned
//     @mkljczk/bergamot-translator npm dependency (MPL-2.0), copied
//     out of node_modules and hash-verified against the pinned build.
//
// Files that already exist with the right hash are kept, so repeat
// builds are offline and fast. Downloads go to a temp file first and
// are renamed into place only after verification.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public", "bergamot");

// Mozilla registry baseUrl (note: no trailing slash in the registry).
const REGISTRY_BASE_URL =
  "https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/";

// Pinned Release base-memory model files: registry path, destination
// under public/bergamot/, expected size and SHA-256 of the .gz file.
const MODEL_FILES = [
  {
    pair: "en-ar",
    part: "model",
    path: "models/en-ar/retrain_base-memory_G3CmhwG_TZext3cys-udHg/exported/model.enar.intgemm.alphas.bin.gz",
    size: 22857819,
    sha256: "88e85e33403cda6b1a529f32dc30c0977a4234285d6f8340e0d630da21b176e5",
  },
  {
    pair: "en-ar",
    part: "lex",
    path: "models/en-ar/retrain_base-memory_G3CmhwG_TZext3cys-udHg/exported/lex.50.50.enar.s2t.bin.gz",
    size: 1639219,
    sha256: "b7466406d7f5e0c493bc65dc7de221aa3e6cd7f95c6fc7dd1e73759520c937ac",
  },
  {
    pair: "en-ar",
    part: "vocab",
    path: "models/en-ar/retrain_base-memory_G3CmhwG_TZext3cys-udHg/exported/vocab.enar.spm.gz",
    size: 418930,
    sha256: "3a4b9e81c0f73ef8ed02c254b3ae99d64f8265afa54a6b838a0870bb4f9d0369",
  },
  {
    pair: "ar-en",
    part: "model",
    path: "models/ar-en/retrain_base-memory_X9fDxFreTOCslPKzb1CXTg/exported/model.aren.intgemm.alphas.bin.gz",
    size: 23224456,
    sha256: "31e032a402a8463a1e19c8e355529f73c0732926b22b1eadc8bade39ecc23a80",
  },
  {
    pair: "ar-en",
    part: "lex",
    path: "models/ar-en/retrain_base-memory_X9fDxFreTOCslPKzb1CXTg/exported/lex.50.50.aren.s2t.bin.gz",
    size: 2259861,
    sha256: "59335a02934f19f5e9bf171de9db8b73b5e95a69dce03a7d2fe6e9e43e3f849e",
  },
  {
    pair: "ar-en",
    part: "vocab",
    path: "models/ar-en/retrain_base-memory_X9fDxFreTOCslPKzb1CXTg/exported/vocab.aren.spm.gz",
    size: 416700,
    sha256: "c379c52857c2f0886ae52a255ac770e5992524782ee20bb0966deca079e9595f",
  },
];

// Worker files copied from the pinned npm dependency. The hashes pin
// @mkljczk/bergamot-translator@0.4.16; bump them together with the
// dependency version in package.json.
const WORKER_FILES = [
  {
    name: "translator-worker.js",
    sha256: "90257af9ee0758983501bdce77ca7ec168cd7360d4689298c20a81b0251d6b62",
  },
  {
    name: "bergamot-translator-worker.js",
    sha256: "bc2fc98d859845162817f9526c39eb1ca4805f7149dfebc0fbcda4d2af68e13c",
  },
  {
    name: "bergamot-translator-worker.wasm",
    sha256: "735d4d95ede043c48f146b9a89336077f18885ad30b7e9a6a86c51a73ca02e7b",
  },
];

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function existingMatches(destination, expectedSha256, expectedSize) {
  try {
    const info = await stat(destination);
    if (expectedSize && info.size !== expectedSize) return false;
    return sha256(await readFile(destination)) === expectedSha256;
  } catch {
    return false;
  }
}

async function placeVerified(destination, buffer, expectedSha256, label) {
  const actual = sha256(buffer);
  if (actual !== expectedSha256) {
    throw new Error(
      `${label}: SHA-256 mismatch (expected ${expectedSha256}, got ${actual}). ` +
        "Refusing to use an unverified file; delete public/bergamot and rebuild, " +
        "or update the pin if the upstream file legitimately changed.",
    );
  }
  await mkdir(dirname(destination), { recursive: true });
  const temp = `${destination}.tmp-${process.pid}`;
  await writeFile(temp, buffer);
  await rename(temp, destination);
}

async function fetchModelFile(file) {
  const destination = join(outDir, "models", file.pair, `${file.part}.gz`);
  if (await existingMatches(destination, file.sha256, file.size)) {
    console.log(`bergamot: models/${file.pair}/${file.part}.gz already present, hash OK`);
    return;
  }
  const url = `${REGISTRY_BASE_URL}${file.path}`;
  console.log(`bergamot: downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`bergamot: download failed (${response.status}) for ${url}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length !== file.size) {
    throw new Error(
      `bergamot: models/${file.pair}/${file.part}.gz size mismatch ` +
        `(expected ${file.size}, got ${buffer.length})`,
    );
  }
  await placeVerified(destination, buffer, file.sha256, `models/${file.pair}/${file.part}.gz`);
  console.log(`bergamot: models/${file.pair}/${file.part}.gz verified (${buffer.length} bytes)`);
}

async function copyWorkerFile(file) {
  const source = join(
    root, "node_modules", "@mkljczk", "bergamot-translator", "worker", file.name,
  );
  const destination = join(outDir, "worker", file.name);
  if (await existingMatches(destination, file.sha256)) {
    console.log(`bergamot: worker/${file.name} already present, hash OK`);
    return;
  }
  let buffer;
  try {
    buffer = await readFile(source);
  } catch {
    throw new Error(
      `bergamot: ${source} not found — run npm install first ` +
        "(@mkljczk/bergamot-translator provides the worker).",
    );
  }
  await placeVerified(destination, buffer, file.sha256, `worker/${file.name}`);
  console.log(`bergamot: worker/${file.name} verified (${buffer.length} bytes)`);
}

for (const file of MODEL_FILES) await fetchModelFile(file);
for (const file of WORKER_FILES) await copyWorkerFile(file);
console.log("bergamot: all offline translation assets ready in public/bergamot/");
