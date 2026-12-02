import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

for (const file of ["deploy", "held-release", "held-release-operator"]) {
  const source = readFileSync(`.github/workflows/${file}.yml`, "utf8");
  const jobs = source
    .split("\njobs:\n")[1]
    .split(/(?:^|\n) {2}[a-z][a-z-]*:\n/)
    .slice(1);
  test(`${file} exposes credentials only to consuming steps`, () => {
    for (const job of jobs) {
      assert.doesNotMatch(job.split("    steps:")[0], /secrets\.|GH_TOKEN:/);
      for (const step of job.split(/\n {6}- /).slice(1)) {
        if (/run: pnpm (install|test:artifacts)/.test(step))
          assert.doesNotMatch(step, /secrets\.|GH_TOKEN:/);
      }
    }
  });
  test(`${file} bounds every job, including admission`, () => {
    for (const job of jobs) {
      const minutes = job
        .split("    steps:")[0]
        .match(/timeout-minutes: (\d+)/);
      assert(minutes, "Missing explicit timeout");
      assert(Number(minutes[1]) <= 60);
    }
  });
}

test("publication steps retain the credentials required by their effects", () => {
  const source = readFileSync(".github/workflows/deploy.yml", "utf8");
  const expectations = {
    "node scripts/publish.mjs": ["NODE_AUTH_TOKEN", "GH_TOKEN"],
    "node scripts/release/backend-rollout.mjs deploy": [
      "GH_TOKEN",
      "DIGITALOCEAN_ACCESS_TOKEN",
    ],
    "node scripts/release/website.mjs deploy": ["GH_TOKEN", "VERCEL_TOKEN"],
    "node scripts/release/container-images.mjs prepare": [
      "GH_TOKEN",
      "GROVE_POSTHOG_KEY",
    ],
    "node scripts/release/assets.mjs": ["GH_TOKEN"],
  };
  for (const [command, keys] of Object.entries(expectations)) {
    const step = source
      .split(/\n {6}- /)
      .find(
        (step) =>
          step.split("\n").includes(`        run: ${command}`) ||
          step.startsWith(`run: ${command}\n`),
      );
    assert(step, command);
    for (const key of keys)
      assert(step.includes(`${key}:`), `${command}: ${key}`);
  }
});
