import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";

test("actual failure recorder writes only safe evidence and redacts rejected input", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "grove-diagnostic-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = fileURLToPath(
    new URL("./failure-receipt.mjs", import.meta.url),
  );
  const env = {
    ...process.env,
    GITHUB_SHA: "a".repeat(40),
    RELEASE_SOURCE_SHA: "b".repeat(40),
    GITHUB_RUN_ID: "123",
    GITHUB_RUN_ATTEMPT: "1",
    GITHUB_JOB: "publish",
    DIAGNOSTIC_RESULTS: '["failure"]',
    SECRET: "private-token",
  };
  const rejected = spawnSync(process.execPath, [script], {
    cwd,
    env: { ...env, GITHUB_SHA: "private-token" },
    encoding: "utf8",
  });
  assert.equal(rejected.status, 1);
  assert.doesNotMatch(
    rejected.stdout + rejected.stderr,
    /private-token|SECRET|actual:/,
  );
  assert.equal(existsSync(join(cwd, "failure-receipt.json")), false);
  const accepted = spawnSync(process.execPath, [script], {
    cwd,
    env,
    encoding: "utf8",
  });
  assert.equal(accepted.status, 0, accepted.stderr);
  const receipt = readFileSync(join(cwd, "failure-receipt.json"), "utf8");
  assert.equal(JSON.parse(receipt).status, "unverified");
  assert.doesNotMatch(receipt, /private-token|SECRET/);
});

test("failure evidence is a strict bounded allowlist, not raw environment or step outputs", async () => {
  const { failureReceipt } = await import("./failure-receipt.mjs");
  const env = {
    GITHUB_SHA: "a".repeat(40),
    RELEASE_SOURCE_SHA: "b".repeat(40),
    GITHUB_RUN_ID: "123",
    GITHUB_RUN_ATTEMPT: "2",
    GITHUB_JOB: "publish",
    DIAGNOSTIC_RESULTS: JSON.stringify(["success", "failure", "skipped"]),
    SECRET: "private-token",
    DATABASE_URL: "postgres://private",
    MESSAGE: "private SQL",
  };
  assert.deepEqual(failureReceipt(env), {
    version: 1,
    source: "b".repeat(40),
    workflowSource: "a".repeat(40),
    run: 123,
    attempt: 2,
    job: "publish",
    status: "unverified",
    conclusions: ["success", "failure", "skipped"],
  });
  for (const patch of [
    { DIAGNOSTIC_RESULTS: '["private SQL"]' },
    { DIAGNOSTIC_RESULTS: JSON.stringify(Array(201).fill("success")) },
    { DIAGNOSTIC_RESULTS: '{"secret":"private"}' },
    { GITHUB_JOB: "private-token" },
    { GITHUB_RUN_ID: "1e4" },
    { GITHUB_SHA: "private-token" },
    { RELEASE_SOURCE_SHA: "private-token" },
  ])
    assert.throws(() => failureReceipt({ ...env, ...patch }));
});

test("disposable service evidence retains only known health, state and exit code", async () => {
  const { serviceEvidence } = await import("./failure-receipt.mjs");
  assert.deepEqual(
    serviceEvidence(
      JSON.stringify({
        Service: "postgres",
        State: "running",
        Health: "healthy",
        ExitCode: 0,
        Command: "private",
        Labels: "private",
      }),
    ),
    [{ service: "postgres", state: "running", health: "healthy", exitCode: 0 }],
  );
  for (const value of [
    "private",
    JSON.stringify({ Service: "private", State: "running" }),
    JSON.stringify({ Service: "postgres", State: "private" }),
  ])
    assert.equal(serviceEvidence(value), null);
});

test("contract diagnostics run before teardown and never upload service logs or configuration", () => {
  const source = readFileSync(".github/workflows/ci.yml", "utf8");
  const contracts = source
    .split("\n  contracts:\n")[1]
    .split("\n  contracts-quality:")[0];
  assert(contracts.includes("node scripts/ci/failure-receipt.mjs"));
  assert(
    contracts.indexOf("failure-receipt.mjs") <
      contracts.indexOf("down --volumes"),
  );
  assert(contracts.includes("path: failure-receipt.json"));
  assert.doesNotMatch(contracts, /compose.*(?:logs|config)|path: .*\.env/);
});

test("release failures preserve sanitized evidence even when an effect step fails", () => {
  const source = readFileSync(".github/workflows/deploy.yml", "utf8");
  for (const job of ["preflight", "migrate", "publish", "deploy", "website"]) {
    const body = source.split(`\n  ${job}:\n`)[1].split(/\n {2}[a-z]+:\n/)[0];
    assert(body.includes("node scripts/ci/failure-receipt.mjs"), job);
    assert(body.includes("path: failure-receipt.json"), job);
  }
  assert.match(source, /if: \$\{\{ always\(\) \}\}[\s\S]*name: migrations-/);
  const publish = source.split("\n  publish:\n")[1].split("\n  deploy:\n")[0];
  assert.match(
    publish,
    /if: \$\{\{ always\(\) \}\}\n {8}uses: actions\/upload-artifact[^\n]*\n {8}with:\n {10}name: release-/,
  );
});
