import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { generationTaskSchema } from "@lib/shared/models";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const modulePath = new URL(
  "../../scripts/testing/routing-evaluation.ts",
  import.meta.url,
).href;

test("offline routing evaluation covers every task and difficulty without provider requests or model-quality claims", async () => {
  const evaluation = await import(modulePath).catch(() => ({}));
  assert.equal(typeof evaluation.evaluateRoutingContracts, "function");
  const network = mock.method(globalThis, "fetch", async () => {
    throw new Error("Offline evaluation must not call fetch");
  });
  try {
    const report = evaluation.evaluateRoutingContracts();
    assert.equal(report.kind, "offline-routing-contracts");
    assert.equal(report.providerCalls, 0);
    assert.equal(report.liveQualityQualified, false);
    assert.equal(report.failed, 0);
    assert.equal(report.passed, generationTaskSchema.options.length * 3 * 6);
    assert.deepEqual(report.tasks, generationTaskSchema.options);
    assert.deepEqual(report, evaluation.evaluateRoutingContracts());
    assert(
      report.results.every((result: { passed: boolean }) => result.passed),
    );
    assert.equal(network.mock.callCount(), 0);
  } finally {
    network.mock.restore();
  }
});

test("offline evaluation CLI writes a private source-labelled report without treating a dirty checkout as exact-head evidence", async () => {
  const directory = await mkdtemp(join(tmpdir(), "grove-routing-report-"));
  const output = join(directory, "report.json");
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [
      "--import",
      "tsx",
      fileURLToPath(modulePath),
      `--out=${output}`,
    ]);
    const report = JSON.parse(await readFile(output, "utf8"));
    assert.equal(report.failed, 0);
    assert.equal(report.providerCalls, 0);
    assert.equal(report.liveQualityQualified, false);
    assert.match(report.source.commit, /^[a-f0-9]{40}$/);
    assert.equal(typeof report.source.dirty, "boolean");
    assert.equal((await stat(output)).mode & 0o777, 0o600);
    assert.equal(JSON.parse(stdout).passed, report.passed);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
