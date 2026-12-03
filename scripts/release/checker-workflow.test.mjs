import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import test from "node:test";

test("production publishes all four images before backend deployment without enabling paragraph transmission", () => {
  const path = ".github/workflows/deploy.yml";
  assert(existsSync(path));
  const workflow = readFileSync(path, "utf8");
  assert.match(workflow, /github\.ref == 'refs\/heads\/production'/);
  assert.match(workflow, /github\.ref_protected == true/);
  assert.match(workflow, /promotion\.mjs wait-ci "\$GITHUB_SHA"/);
  assert.match(workflow, /promotion\.mjs production "\$GITHUB_SHA"/);
  assert.match(workflow, /preflight:\n\s+needs: candidate/);
  assert.match(workflow, /migrate:\n\s+needs: \[candidate, preflight\]/);
  assert.match(workflow, /publish:\n\s+needs: \[candidate, migrate\]/);
  assert.match(workflow, /environment: production/);
  assert.match(workflow, /ref: \$\{\{ needs\.candidate\.outputs\.sha \}\}/);
  assert.match(
    workflow,
    /RELEASE_SOURCE_SHA: \$\{\{ needs\.candidate\.outputs\.sha \}\}/,
  );
  assert.match(workflow, /container-images\.mjs preflight/);
  assert.match(workflow, /container-images\.mjs prepare/);
  assert.match(workflow, /container-images\.mjs promote/);
  assert.match(workflow, /container-images\.json/);
  assert.match(workflow, /actions\/upload-artifact@[a-f0-9]{40}/);
  assert.doesNotMatch(workflow, /--languagetool-digest|LANGUAGETOOL_URL/);
});

test("production carries the verified checker digest and rollout flag into proposal and waited deployment", () => {
  const workflow = readFileSync(".github/workflows/deploy.yml", "utf8");
  assert.match(
    workflow,
    /languagetool_digest: \$\{\{ steps.image.outputs.languagetool_digest \}\}/,
  );
  assert.match(
    workflow,
    /GROVE_LANGUAGETOOL_DEPLOY: \$\{\{ vars.GROVE_LANGUAGETOOL_DEPLOY \}\}/,
  );
  assert.match(
    workflow,
    /GROVE_LANGUAGETOOL_DIGEST: \$\{\{ needs.publish.outputs.languagetool_digest \}\}/,
  );
  assert.match(workflow, /node scripts\/release\/backend-rollout.mjs propose/);
  assert.match(workflow, /node scripts\/release\/backend-rollout.mjs deploy/);
  assert.doesNotMatch(workflow, /LANGUAGETOOL_URL|languagetool-sha-/);
});

test("checker startup recovery is included in the actual image rehearsal", () => {
  const verify = readFileSync("ops/languagetool/verify.sh", "utf8");
  assert.match(verify, /bash ops\/languagetool\/test-startup\.sh/);
  assert.match(verify, /bash ops\/languagetool\/test-selected-rules\.sh/);
  assert.match(
    verify,
    /bash ops\/languagetool\/test-prepared-dictionaries\.sh/,
  );
  assert.match(verify, /bash ops\/languagetool\/test-cold-start\.sh/);
});

for (const failedRoster of ["none", "proofing", "default"])
  test(`actual checker fixture drains the service roster and rejects failed discovery: ${failedRoster}`, () => {
    const directory = mkdtempSync(
      join(
        process.env.CI ? tmpdir() : "/tmp/opencode",
        "grove-checker-roster-",
      ),
    );
    const marker = join(directory, "build-reached");
    const bin = join(directory, "bin");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "docker"),
      `#!/usr/bin/env node
const fs = require("node:fs"), args = process.argv.slice(2);
process.stdout.on("error", () => process.exit(73));
if (args.includes("config") && args.includes("--services")) {
  if (args.includes("--profile")) {
    // More than a pipe buffer makes an early grep -q exit deterministically
    // break the producer, even though the requested service is present.
    process.stdout.write("languagetool\\n" + "worker\\n".repeat(200000));
    if (process.env.FAILED_ROSTER === "proofing") process.exitCode = 29;
  } else {
    process.stdout.write("api\\nworker\\n");
    if (process.env.FAILED_ROSTER === "default") process.exitCode = 29;
  }
} else if (args.includes("config")) {
  console.log(JSON.stringify({services: {
    api: {environment: {LANGUAGETOOL_URL: ""}, networks: {proofing: {}}, depends_on: {}},
    worker: {environment: {}},
    languagetool: {networks: {proofing: {}}, logging: {driver: "none"}},
  }}));
} else if (args.includes("up")) {
  fs.writeFileSync(process.env.ROSTER_MARKER, "reached");
  process.exitCode = 41; // Stop before any actual image/container operation.
} else if (!args.includes("down")) process.exitCode = 51;
`,
      { mode: 0o700 },
    );
    try {
      const result = spawnSync("bash", ["ops/languagetool/verify.sh"], {
        encoding: "utf8",
        timeout: 10000,
        env: {
          ...process.env,
          PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`,
          ROSTER_MARKER: marker,
          FAILED_ROSTER: String(failedRoster),
          GROVE_LT_TEST_NETWORK_FILE: "",
        },
      });
      assert.equal(
        result.status,
        failedRoster === "none" ? 41 : failedRoster === "default" ? 29 : 1,
        result.stderr,
      );
      assert.equal(existsSync(marker), failedRoster === "none");
      if (failedRoster === "proofing")
        assert.match(result.stderr, /Missing optional proofing service/);
      else
        assert.doesNotMatch(result.stderr, /Missing optional proofing service/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

test("regional startup retains the normal runtime limits and checks each region", () => {
  const properties = readFileSync("ops/languagetool/server.properties", "utf8");
  assert.match(properties, /^pipelinePrewarming=true$/m);
  assert.match(properties, /^preferredLanguages=en-US$/m);
  assert.match(properties, /^maxCheckTimeMillis=10000$/m);
  assert.match(properties, /^maxPipelinePoolSize=1$/m);
  assert.match(properties, /^cacheSize=0$/m);
  const server = readFileSync("ops/languagetool/GroveServer.java", "utf8");
  for (const locale of [
    "en-US",
    "en-CA",
    "en-GB",
    "en-AU",
    "en-NZ",
    "en-ZA",
    "fr-FR",
    "fr-CA",
    "fr-BE",
    "fr-CH",
    "de-DE",
    "de-AT",
    "de-CH",
  ])
    assert.ok(server.includes(`"${locale}"`));
  const start = readFileSync("ops/languagetool/start.sh", "utf8");
  assert.match(start, /-Xmx1024m/);
  assert.match(start, /2147483648/);
});
