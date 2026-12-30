#!/usr/bin/env node
// Generate the Tauri updater manifest (latest.json) for a Windows NSIS
// release. Used by the staged Windows release workflow on version tags;
// kept as a plain script so it can be unit-tested without CI.
//
// Usage:
//   node scripts/generate-latest-json.mjs \
//     --version 1.6.1 --repo Msrfr4/StudyFlow --tag 1.6.1 \
//     --installer path/to/StudyFlow_1.6.1_x64-setup.exe \
//     --signature path/to/StudyFlow_1.6.1_x64-setup.exe.sig \
//     --notes docs/RELEASE_NOTES_1.6.1.md --out latest.json
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

export function buildLatestJson({ version, repo, tag, installerName, signature, notes, pubDate }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Invalid version: ${version}`);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Invalid repo: ${repo}`);
  if (!installerName.endsWith("-setup.exe")) throw new Error(`Invalid installer: ${installerName}`);
  const sig = String(signature).trim();
  if (!sig) throw new Error("Signature file is empty");
  const url = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(installerName)}`;
  const platform = { signature: sig, url };
  return {
    version,
    notes: String(notes ?? "").trim(),
    pub_date: pubDate ?? new Date().toISOString(),
    platforms: {
      "windows-x86_64": platform,
      "windows-x86_64-nsis": platform,
    },
  };
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1 || !process.argv[i + 1]) throw new Error(`Missing --${name}`);
  return process.argv[i + 1];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const installer = arg("installer");
  const manifest = buildLatestJson({
    version: arg("version"),
    repo: arg("repo"),
    tag: arg("tag"),
    installerName: basename(installer),
    signature: readFileSync(arg("signature"), "utf8"),
    notes: readFileSync(arg("notes"), "utf8"),
  });
  writeFileSync(arg("out"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Wrote ${arg("out")} for StudyFlow ${manifest.version}`);
}
