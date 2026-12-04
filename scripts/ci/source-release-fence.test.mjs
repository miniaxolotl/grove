import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import test from "node:test";

const workflow = readFileSync(".github/workflows/release.yml", "utf8");
const configured = workflow
  .split(
    "- name: Reject a superseded queued source before release mutations\n",
  )[1]
  .match(/run: (node scripts\/ci\/current-ref\.mjs[^\n]*)/)[1]
  .split(" ")
  .slice(1);
configured[0] = resolve(configured[0]);

function fixture(check) {
  const cwd = mkdtempSync(join(tmpdir(), "grove-source-fence-"));
  const statePath = join(cwd, "state.json");
  mkdirSync(join(cwd, "bin"));
  writeFileSync(
    join(cwd, "bin/gh"),
    `#!/usr/bin/env node
const fs=require('node:fs'),assert=require('node:assert/strict'),args=process.argv.slice(2),file=process.env.FENCE_STATE,s=JSON.parse(fs.readFileSync(file));
assert.deepEqual(args,['api','--hostname','github.com','--method','GET','--include','repos/miniaxolotl/grove/git/ref/heads/development']);
s.reads++;fs.writeFileSync(file,JSON.stringify(s));console.log('HTTP/2.0 200 OK\\n\\n'+JSON.stringify({object:{sha:s.stale?'b'.repeat(40):process.env.GITHUB_SHA}}));
`,
    { mode: 0o700 },
  );
  const execute = (patch = {}, args = configured, options = {}) => {
    writeFileSync(statePath, JSON.stringify({ reads: 0, ...options }));
    const result = spawnSync(process.execPath, args, {
      cwd,
      encoding: "utf8",
      timeout: 10_000,
      env: {
        ...process.env,
        PATH: `${cwd}/bin:${process.env.PATH}`,
        FENCE_STATE: statePath,
        GITHUB_ACTIONS: "true",
        GITHUB_REPOSITORY: "miniaxolotl/grove",
        GITHUB_REF: "refs/heads/development",
        GITHUB_REF_PROTECTED: "true",
        GITHUB_SHA: "a".repeat(40),
        GITHUB_WORKFLOW_REF:
          "miniaxolotl/grove/.github/workflows/release.yml@refs/heads/development",
        ...patch,
      },
    });
    return { ...result, reads: JSON.parse(readFileSync(statePath)).reads };
  };
  try {
    check(execute);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("the actual Source Release fence admits current protected development before Release Please", () => {
  fixture((execute) => {
    const result = execute();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.reads, 1);
  });
  assert(
    workflow.indexOf("current-ref.mjs") <
      workflow.indexOf("googleapis/release-please-action@"),
  );
});

test("the Source Release fence rejects stale or unrelated workflow authority", () => {
  fixture((execute) => {
    const stale = execute({}, configured, { stale: true });
    assert.equal(stale.status, 1);
    assert.equal(stale.reads, 1);
    for (const patch of [
      { GITHUB_ACTIONS: "false" },
      { GITHUB_REF_PROTECTED: "false" },
      { GITHUB_REF: "refs/heads/production" },
      { GITHUB_REPOSITORY: "foreign/repo" },
      { GITHUB_SHA: "HEAD" },
      {
        GITHUB_WORKFLOW_REF:
          "miniaxolotl/grove/.github/workflows/deploy.yml@refs/heads/development",
      },
      {
        GITHUB_WORKFLOW_REF:
          "miniaxolotl/grove/.github/workflows/release.yml@refs/heads/feature",
      },
    ]) {
      const result = execute(patch);
      assert.equal(result.status, 1);
      assert.equal(result.reads, 0, JSON.stringify(patch));
    }
  });
});

test("Source Release admission never widens the default production mutation fence", () => {
  fixture((execute) => {
    for (const args of [
      [resolve("scripts/ci/current-ref.mjs")],
      [resolve("scripts/ci/current-ref.mjs"), "unknown"],
      [resolve("scripts/ci/current-ref.mjs"), "source-release", "extra"],
    ]) {
      const result = execute({}, args);
      assert.equal(result.status, 1);
      assert.equal(result.reads, 0);
    }
  });
});
