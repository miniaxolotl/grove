import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

export function failureReceipt(env) {
  for (const key of ["GITHUB_SHA", "RELEASE_SOURCE_SHA"])
    if (key === "GITHUB_SHA" || env[key] !== undefined)
      assert.match(env[key] ?? "", /^[a-f0-9]{40}$/);
  for (const key of ["GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT"]) {
    assert.match(env[key] ?? "", /^[1-9]\d{0,14}$/);
    assert(Number.isSafeInteger(Number(env[key])));
  }
  assert(
    [
      "contracts",
      "candidate",
      "preflight",
      "migrate",
      "publish",
      "deploy",
      "website",
      "record",
    ].includes(env.GITHUB_JOB),
  );
  assert((env.DIAGNOSTIC_RESULTS?.length ?? Infinity) < 4096);
  const conclusions = JSON.parse(env.DIAGNOSTIC_RESULTS);
  assert(Array.isArray(conclusions) && conclusions.length <= 200);
  for (const result of conclusions)
    assert(["success", "failure", "cancelled", "skipped"].includes(result));
  return {
    version: 1,
    source: env.RELEASE_SOURCE_SHA ?? env.GITHUB_SHA,
    workflowSource: env.GITHUB_SHA,
    run: Number(env.GITHUB_RUN_ID),
    attempt: Number(env.GITHUB_RUN_ATTEMPT),
    job: env.GITHUB_JOB,
    status: "unverified",
    conclusions,
  };
}

export function serviceEvidence(text) {
  try {
    assert(text.length <= 65536);
    const rows = text
      .trim()
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => JSON.parse(line));
    assert(rows.length <= 3);
    const seen = new Set();
    return rows.map((row) => {
      assert(["postgres", "rabbitmq", "media-storage"].includes(row.Service));
      assert(!seen.has(row.Service));
      seen.add(row.Service);
      assert(
        [
          "running",
          "exited",
          "created",
          "restarting",
          "paused",
          "dead",
          "removing",
        ].includes(row.State),
      );
      assert(["healthy", "unhealthy", "starting", ""].includes(row.Health));
      assert(
        Number.isInteger(row.ExitCode) &&
          row.ExitCode >= 0 &&
          row.ExitCode <= 255,
      );
      return {
        service: row.Service,
        state: row.State,
        health: row.Health,
        exitCode: row.ExitCode,
      };
    });
  } catch {
    return null;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const receipt = failureReceipt(process.env);
    if (receipt.job === "contracts") {
      receipt.services = null;
      try {
        receipt.services = serviceEvidence(
          execFileSync(
            "docker",
            [
              "compose",
              "--file",
              "docker-compose.ci.yml",
              "ps",
              "--all",
              "--format",
              "json",
            ],
            {
              encoding: "utf8",
              timeout: 10000,
              maxBuffer: 65536,
              stdio: ["ignore", "pipe", "pipe"],
            },
          ),
        );
      } catch {
        /* Missing evidence is not a healthy service. Never retain raw errors. */
      }
    }
    writeFileSync(
      "failure-receipt.json",
      `${JSON.stringify(receipt, null, 2)}\n`,
      { mode: 0o600 },
    );
  } catch {
    process.stderr.write(
      "Failure diagnostics unavailable; inspect the workflow attempt.\n",
    );
    process.exitCode = 1;
  }
}
