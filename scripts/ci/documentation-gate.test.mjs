import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import process from "node:process";
import { URL } from "node:url";
import test from "node:test";
import { classify, evaluateGate } from "./selection.mjs";

const policy = JSON.parse(
  readFileSync(new URL("./job-policy.json", import.meta.url), "utf8"),
);
const readWorkflow = (name) =>
  readFileSync(
    new URL(`../../.github/workflows/${name}.yml`, import.meta.url),
    "utf8",
  );
const docsOnlyNeeds = () => ({
  changes: {
    result: "success",
    outputs: {
      selection: JSON.stringify(
        classify(policy, ["documentation/notebook.md"]),
      ),
    },
  },
  promotion: { result: "success" },
  ...Object.fromEntries(policy.jobs.map((job) => [job, { result: "skipped" }])),
});

test("docs-only CI cannot pass without a completed successful documentation check", () => {
  assert.throws(() => evaluateGate(policy, docsOnlyNeeds()));
  for (const result of ["failure", "cancelled", "skipped", undefined])
    assert.throws(() =>
      evaluateGate(policy, {
        ...docsOnlyNeeds(),
        documentation: { result },
      }),
    );
  assert.equal(
    evaluateGate(policy, {
      ...docsOnlyNeeds(),
      documentation: { result: "success" },
    }),
    true,
  );
});

test("the actual gate CLI requires documentation without selecting unrelated runtime jobs", () => {
  for (const result of ["success", "failure", "skipped"]) {
    const needs = {
      ...docsOnlyNeeds(),
      documentation: { result },
    };
    const run = spawnSync(
      process.execPath,
      ["scripts/ci/selection.mjs", "gate"],
      {
        encoding: "utf8",
        timeout: 10_000,
        env: { ...process.env, NEEDS_JSON: JSON.stringify(needs) },
      },
    );
    assert.equal(run.status, result === "success" ? 0 : 1, run.stderr);
    assert(
      Object.values(JSON.parse(needs.changes.outputs.selection)).every(
        (value) => value === false,
      ),
    );
  }
});

test("CI always invokes the reusable documentation check and includes it in CI Gate", () => {
  const ci = readWorkflow("ci");
  const documentation = ci
    .split("\n  documentation:\n")[1]
    ?.split(/\n {2}[\w-]+:\n/)[0];
  assert(documentation, "Documentation must be a CI job");
  assert.match(
    documentation,
    /uses: \.\/\.github\/workflows\/documentation\.yml/,
  );
  assert.doesNotMatch(documentation, /\bif:|\bneeds:/);
  const gate = ci.split("\n  ci-gate:\n")[1]?.split(/\n {2}[\w-]+:\n/)[0];
  assert.match(gate, /needs:[\s\S]*\bdocumentation\b/);
});

test("standalone documentation events retain stacked PRs without duplicating ordinary CI", () => {
  const docs = readWorkflow("documentation");
  assert.match(docs, /^ {2}workflow_call:/m);
  assert.match(
    docs,
    /pull_request:\n {4}branches-ignore: \[development, production\]/,
  );
  assert.doesNotMatch(docs, /^ {2}push:/m);
  assert.match(docs, /^ {2}workflow_dispatch:/m);
  assert.match(docs, /run: pnpm test:docs/);
  assert.match(docs, /timeout-minutes: 10/);
  assert.doesNotMatch(docs, /secrets\.|: write|continue-on-error/);
});
