import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

for (const [file, group] of Object.entries({
  release: "release-please-development",
  deploy: "production-release",
  "held-release": "production-release",
  "held-release-operator": "production-release",
})) {
  test(`${file} retains pending operations without cancelling the active writer`, () => {
    const source = readFileSync(`.github/workflows/${file}.yml`, "utf8");
    assert(
      source.includes(
        `concurrency:\n  group: ${group}\n  cancel-in-progress: false\n  queue: max\n`,
      ),
    );
  });
}

test("lint adapter supports only the explicit validated native queue extension", async () => {
  const { lintInput } = await import("./queued-workflows.mjs");
  const base =
    "concurrency:\n  group: production-release\n  cancel-in-progress: false\n  queue: max\njobs:\n  broken: true\n";
  const expected = base.replace("  queue: max", "");
  assert.equal(lintInput(base), expected);
  assert.equal(lintInput(base).split("\n").length, base.split("\n").length);
  for (const invalid of [
    base.replace("max", "unlimited"),
    base.replace("false", "true"),
    base.replace("production-release", "unreviewed-group"),
    base.replace("  queue: max", "  queue: ${{ inputs.queue }}"),
    base.replace("  queue: max", "  queue: max\n  queue: max"),
    base.replace("  queue: max", "  queue: max\n  typo: yes"),
    base.replace("concurrency:", "concurrency: &queue"),
  ])
    assert.equal(
      lintInput(invalid),
      invalid,
      "Unsupported forms must reach actionlint unchanged and fail",
    );
});
