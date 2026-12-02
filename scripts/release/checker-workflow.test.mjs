import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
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
