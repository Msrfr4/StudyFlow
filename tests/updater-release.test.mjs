import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLatestJson } from "../scripts/generate-latest-json.mjs";

test("latest.json manifest points at the signed NSIS installer", () => {
  const manifest = buildLatestJson({
    version: "1.6.1",
    repo: "Msrfr4/StudyFlow",
    tag: "1.6.1",
    installerName: "StudyFlow_1.6.1_x64-setup.exe",
    signature: "  abc123signature\n",
    notes: "Fixes",
    pubDate: "2026-12-30T00:00:00.000Z",
  });
  assert.equal(manifest.version, "1.6.1");
  assert.equal(
    manifest.platforms["windows-x86_64"].url,
    "https://github.com/Msrfr4/StudyFlow/releases/download/1.6.1/StudyFlow_1.6.1_x64-setup.exe",
  );
  assert.equal(manifest.platforms["windows-x86_64"].signature, "abc123signature");
  assert.deepEqual(
    manifest.platforms["windows-x86_64-nsis"],
    manifest.platforms["windows-x86_64"],
  );
  assert.throws(
    () =>
      buildLatestJson({
        version: "1.6.1",
        repo: "Msrfr4/StudyFlow",
        tag: "1.6.1",
        installerName: "StudyFlow_1.6.1_x64-setup.exe",
        signature: " ",
        notes: "",
      }),
    /empty/,
  );
});

test("staged Windows workflow signs and publishes updater assets on tags", () => {
  const workflow = readFileSync("docs/windows-release-workflow.yml", "utf8");
  assert.match(workflow, /TAURI_SIGNING_PRIVATE_KEY: \$\{\{ secrets\.TAURI_SIGNING_PRIVATE_KEY \}\}/);
  assert.match(workflow, /createUpdaterArtifacts/);
  assert.match(workflow, /generate-latest-json\.mjs/);
  assert.match(workflow, /gh release (create|upload)/);
  assert.match(workflow, /latest\.json/);
  assert.match(workflow, /\.sig/);
  // Fork PRs have no secrets: the workflow must not force signing there.
  assert.match(workflow, /TAURI_SIGNING_PRIVATE_KEY.*-eq ''|IsNullOrWhiteSpace/);
});
