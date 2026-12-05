import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const job = (workflow, name) =>
  workflow.split(`\n  ${name}:\n`)[1]?.split(/\n {2}[a-z]+:\n/)[0];

test("production checks migration readiness before expensive qualification without publication or DDL", () => {
  const workflow = readFileSync(".github/workflows/deploy.yml", "utf8");
  const preflight = job(workflow, "preflight");
  assert(preflight, "Missing pre-migration qualification job");
  assert.match(preflight, /needs: candidate/);
  assert.match(preflight, /environment: production/);
  assert.match(preflight, /ref: \$\{\{ needs.candidate.outputs.sha \}\}/);
  assert.match(preflight, /persist-credentials: false/);
  assert.match(preflight, /timeout-minutes: \d+/);
  assert.doesNotMatch(
    preflight,
    /: write|database-preflight|continue-on-error/,
  );
  for (const command of [
    "pnpm build",
    "pnpm test:artifacts",
    "npm whoami",
    "node scripts/ci/current-ref.mjs",
    "node --import tsx scripts/release/database-rollout.mjs --check",
    "node scripts/release/preflight-production.mjs",
    "node scripts/release/website.mjs preflight",
    "node scripts/release/website.mjs image-config",
    "node scripts/release/assets.mjs preflight",
    "node scripts/publish.mjs --dry-run",
    "node scripts/release/container-images.mjs qualify",
  ])
    assert(preflight.includes(command), command);
  assert.doesNotMatch(
    preflight,
    /container-images.mjs (prepare|promote)|telemetry-release/,
  );
  assert.match(preflight, /path: failure-receipt.json/);
  assert.match(job(workflow, "migrate"), /needs: \[candidate, preflight\]/);
  const publish = job(workflow, "publish");
  for (const command of [
    "database-preflight.mjs",
    "preflight-production.mjs",
    "npm whoami",
    "website.mjs preflight",
    "assets.mjs preflight",
    "publish.mjs --dry-run",
    "container-images.mjs preflight",
    "container-images.mjs prepare",
  ])
    assert(publish.includes(command), `Missing late recheck: ${command}`);
  const earlyEnv = preflight.split("    steps:")[0];
  assert.doesNotMatch(earlyEnv, /secrets\./, "Credentials must be step-scoped");
  const readiness = preflight
    .split(
      "      - name: Check retained migration readiness without changes\n",
    )[1]
    ?.split("      - ")[0];
  assert.match(readiness, /secrets.GROVE_MIGRATION_DATABASE_URL/);
  assert.match(readiness, /database-rollout.mjs --check/);
  assert(
    preflight.indexOf("database-rollout.mjs --check") <
      preflight.indexOf("pnpm build"),
  );
  assert.match(preflight, /path: migration-readiness.json/);
  assert.doesNotMatch(preflight.replace(readiness, ""), /DATABASE_URL/);
  assert.equal(
    (workflow.match(/secrets.GROVE_MIGRATION_DATABASE_URL/g) ?? []).length,
    2,
  );
});
