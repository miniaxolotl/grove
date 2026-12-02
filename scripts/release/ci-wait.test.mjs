import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";
import * as promotion from "./promotion.mjs";

const policy = JSON.parse(
  readFileSync(new URL("./policy.json", import.meta.url), "utf8"),
);
const sha = "a".repeat(40);
const budget = 45 * 60_000;
const run = (patch = {}) => ({
  id: 101,
  path: ".github/workflows/ci.yml",
  run_attempt: 2,
  head_sha: sha,
  head_repository: { full_name: policy.repository },
  event: "push",
  status: "completed",
  conclusion: "success",
  ...patch,
});
const jobs = (item) =>
  policy.ciJobs.map((name) => ({
    name,
    run_id: item.id,
    run_attempt: item.run_attempt,
    head_sha: item.head_sha,
    status: "completed",
    conclusion: "success",
  }));
function status(runs, readJobs = jobs, exclude = 999) {
  assert.equal(typeof promotion.ciStatus, "function");
  return promotion.ciStatus(policy, sha, runs, readJobs, exclude);
}
function wait(options) {
  assert.equal(typeof promotion.waitForCi, "function");
  return promotion.waitForCi(policy, sha, options);
}

test("CI state distinguishes absent/pending independent runs from completed failures", () => {
  assert.deepEqual(status([]), { status: "pending" });
  for (const value of [
    "queued",
    "in_progress",
    "waiting",
    "pending",
    "requested",
  ])
    assert.deepEqual(status([run({ status: value, conclusion: null })]), {
      status: "pending",
    });
  for (const value of [
    "failure",
    "cancelled",
    "timed_out",
    "action_required",
    "skipped",
    "neutral",
    "startup_failure",
  ])
    assert.deepEqual(status([run({ conclusion: value })]), {
      status: "failed",
      id: 101,
      attempt: 2,
    });
  assert.deepEqual(status([run({ status: "unexpected", conclusion: null })]), {
    status: "failed",
    id: 101,
    attempt: 2,
  });
});

test("CI state preserves any qualified success and waits for a newer active rerun", () => {
  const failed = run({ id: 102, conclusion: "failure" });
  assert.deepEqual(status([failed, run()]), { status: "success", id: 101 });
  assert.deepEqual(
    status([failed, run({ id: 103, status: "queued", conclusion: null })]),
    { status: "pending" },
  );
  assert.deepEqual(status([run({ id: 103, run_attempt: 3 })]), {
    status: "success",
    id: 103,
  });
  assert.deepEqual(
    status([run({ run_attempt: 3, status: "in_progress", conclusion: null })]),
    { status: "pending" },
  );
  assert.deepEqual(status([run(), failed]), { status: "success", id: 101 });
});

test("foreign, PR-only, wrong-source, wrong-workflow and self evidence cannot end the source wait", () => {
  for (const patch of [
    { head_repository: { full_name: "foreign/repository" } },
    { event: "pull_request" },
    { head_sha: "b".repeat(40) },
    { path: ".github/workflows/other.yml" },
    { id: 999 },
    { run_attempt: 0 },
  ]) {
    const readJobs = () => assert.fail("ineligible run must not read jobs");
    assert.deepEqual(
      status([run({ ...patch, conclusion: "failure" })], readJobs),
      { status: "pending" },
    );
    assert.deepEqual(status([run(patch)], readJobs), { status: "pending" });
  }
});

test("completed success without exact complete attempt/job evidence is terminal, never accepted", () => {
  const item = run();
  for (const values of [
    jobs(item).slice(1),
    [...jobs(item), jobs(item)[0]],
    jobs(item).map((job) => ({ ...job, run_attempt: 1 })),
    jobs(item).map((job) => ({ ...job, run_id: 404 })),
    jobs(item).map((job) => ({ ...job, head_sha: "b".repeat(40) })),
    jobs(item).map((job) => ({ ...job, conclusion: "skipped" })),
  ])
    assert.deepEqual(
      status([item], () => values),
      { status: "failed", id: 101, attempt: 2 },
    );
});

test("source wait polls only explicit pending state and accepts the completed exact rerun", async () => {
  const failed = run({ conclusion: "failure" });
  const states = [
    [],
    [failed, run({ id: 102, status: "queued", conclusion: null })],
    [run({ id: 102, status: "in_progress", conclusion: null })],
    [run({ id: 102, run_attempt: 3 })],
  ];
  let time = 0;
  const delays = [];
  const result = await wait({
    check: () => status(states.shift()),
    now: () => time,
    wait: async (delay) => {
      delays.push(delay);
      time += delay;
    },
  });
  assert.equal(result, 102);
  assert.deepEqual(delays, [20_000, 20_000, 20_000]);
  assert.equal(states.length, 0);
});

test("terminal CI and unavailable evidence stop without another poll or sleep", async () => {
  let reads = 0;
  await assert.rejects(
    wait({
      check: () => {
        reads++;
        return status([run({ conclusion: "failure" })]);
      },
      now: () => 0,
      wait: () => assert.fail("terminal CI must not sleep"),
    }),
    (error) =>
      /https:\/\/github.com\/miniaxolotl\/grove\/actions\/runs\/101/.test(
        error.message,
      ) &&
      /attempt 2/.test(error.message) &&
      /retry/i.test(error.message),
  );
  assert.equal(reads, 1);
  const unavailable = new Error("Synthetic bounded read failure");
  await assert.rejects(
    wait({
      check: () => {
        throw unavailable;
      },
      now: () => 0,
      wait: () =>
        assert.fail("exhausted read recovery must not start a 45-minute loop"),
    }),
    (error) => error === unavailable,
  );
});

test("wait deadline clamps the final sleep, prevents another read and rejects late success", async () => {
  let time = 0,
    reads = 0;
  const delays = [];
  await assert.rejects(
    wait({
      check: () => {
        reads++;
        time = budget - 500;
        return { status: "pending" };
      },
      now: () => time,
      wait: async (delay) => {
        delays.push(delay);
        time += delay;
      },
    }),
    /timed out/i,
  );
  assert.equal(reads, 1);
  assert.deepEqual(delays, [500]);
  time = 0;
  await assert.rejects(
    wait({
      check: () => {
        time = budget;
        return { status: "success", id: 101 };
      },
      now: () => time,
      wait: () => assert.fail("late evidence must not sleep or succeed"),
    }),
    /timed out/i,
  );
});

test("custom CI verifier retains arguments and successful return but failures do not poll", async () => {
  const directory = mkdtempSync(join(tmpdir(), "grove-ci-verifier-"));
  const verifier = join(directory, "verify.sh");
  const argumentsFile = join(directory, "arguments.txt");
  const settings = { ...policy, ciVerifier: verifier };
  const writeVerifier = (code) =>
    writeFileSync(
      verifier,
      `printf '%s\\n' "$@" > '${argumentsFile}'\nexit ${code}\n`,
    );
  const options = { wait: () => assert.fail("custom verifier must not poll") };
  try {
    writeVerifier(0);
    assert.equal(promotion.verifyCi(settings, sha), undefined);
    assert.equal(await waitForCustom(), undefined);
    assert.deepEqual(readFileSync(argumentsFile, "utf8").trim().split("\n"), [
      "--repository",
      policy.repository,
      "--sha",
      sha,
      ...(process.env.GITHUB_RUN_ID
        ? ["--exclude-run-id", process.env.GITHUB_RUN_ID]
        : []),
    ]);
    writeVerifier(1);
    assert.throws(() => promotion.verifyCi(settings, sha));
    await assert.rejects(waitForCustom());
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  function waitForCustom() {
    return promotion.waitForCi(settings, sha, options);
  }
});

test("custom CI verifier cannot run past the remaining wait budget", async () => {
  const directory = mkdtempSync(join(tmpdir(), "grove-ci-verifier-deadline-"));
  const verifier = join(directory, "verify.sh");
  writeFileSync(
    verifier,
    `exec '${process.execPath}' -e 'process.on("SIGTERM", () => {}); setTimeout(() => {}, 2000)'\n`,
  );
  let reads = 0;
  try {
    await assert.rejects(
      promotion.waitForCi({ ...policy, ciVerifier: verifier }, sha, {
        now: () => (reads++ === 0 ? 0 : budget - 50),
        wait: () => assert.fail("an expired verifier must not poll"),
      }),
      (error) => error.code === "ETIMEDOUT" && error.signal === "SIGKILL",
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function cli(options, check, expireAfterReads) {
  const directory = mkdtempSync(join(tmpdir(), "grove-ci-wait-"));
  const statePath = join(directory, "state.json");
  writeFileSync(
    statePath,
    JSON.stringify({
      run: run(),
      jobs: jobs(run()),
      http: 200,
      reads: [],
      ...options,
    }),
  );
  writeFileSync(
    join(directory, "gh"),
    `#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const args = process.argv.slice(2);
assert.deepEqual(args.slice(0, 6), ["api", "--hostname", "github.com", "--method", "GET", "--include"]);
const file = process.env.SYNTHETIC_STATE;
const state = JSON.parse(fs.readFileSync(file));
const endpoint = args[6];
state.reads.push(endpoint);
const http = state.firstStatus ?? state.http;
delete state.firstStatus;
let body;
if(http !== 200) body = "private provider body";
else if(endpoint.includes("actions/workflows/ci.yml/runs?head_sha=")) body = JSON.stringify({workflow_runs: state.badCollection ? "private malformed collection" : state.runPages ? state.runPages.shift() : [state.run]});
else if(endpoint.includes("/attempts/2/jobs?")) body = JSON.stringify({jobs: state.jobPages ? state.jobPages.shift() : state.jobs});
else throw new Error("Unexpected synthetic read");
fs.writeFileSync(file, JSON.stringify(state));
process.stdout.write("HTTP/2.0 " + http + " Synthetic\\n\\n" + body);
`,
    { mode: 0o700 },
  );
  try {
    const result = spawnSync(
      process.execPath,
      expireAfterReads === undefined
        ? [
            fileURLToPath(new URL("./promotion.mjs", import.meta.url)),
            "wait-ci",
            sha,
          ]
        : [
            "--input-type=module",
            "--eval",
            `import { readFileSync } from 'node:fs';
             import { waitForCi } from ${JSON.stringify(new URL("./promotion.mjs", import.meta.url).href)};
             await waitForCi(${JSON.stringify(policy)}, ${JSON.stringify(sha)}, {
               now: () => JSON.parse(readFileSync(process.env.SYNTHETIC_STATE)).reads.length >= ${expireAfterReads} ? ${budget} : 0,
               wait: () => { throw new Error('Expired reads must not sleep'); },
             });`,
          ],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          PATH: `${directory}${delimiter}${process.env.PATH}`,
          GITHUB_REPOSITORY: policy.repository,
          GITHUB_RUN_ID: "999",
          SYNTHETIC_STATE: statePath,
        },
      },
    );
    check(result, JSON.parse(readFileSync(statePath, "utf8")));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("actual wait CLI exits promptly on terminal CI, auth and malformed collection without leaking provider text", () => {
  for (const options of [
    {
      run: run({
        conclusion: "failure",
        html_url: "https://foreign.invalid/private",
      }),
    },
    { http: 401 },
    { badCollection: true },
    { jobs: jobs(run()).slice(1) },
  ])
    cli(options, (result, state) => {
      assert.equal(
        result.signal,
        null,
        "terminal wait must exit, not consume its 45-minute budget",
      );
      assert.equal(result.status, 1, result.stderr);
      assert.doesNotMatch(
        result.stdout + result.stderr,
        /private|foreign\.invalid/,
      );
      assert(state.reads.length <= 2);
    });
});

test("actual wait CLI preserves bounded transient-read recovery and exact successful job admission", () => {
  cli({ firstStatus: 503 }, (result, state) => {
    assert.equal(result.status, 0, result.stderr);
    assert.equal(state.reads.length, 3);
    assert(
      state.reads.every((endpoint) =>
        endpoint.startsWith(`repos/${policy.repository}/actions/`),
      ),
    );
  });
});

test("actual wait CLI retains successful run and exact-attempt job pagination", () => {
  cli(
    {
      runPages: [Array(100).fill(run({ event: "pull_request" })), [run()]],
      jobPages: [Array(100).fill({ name: "Other job" }), jobs(run())],
    },
    (result, state) => {
      assert.equal(result.status, 0, result.stderr);
      assert.equal(state.reads.length, 4);
      assert.equal(state.runPages.length, 0);
      assert.equal(state.jobPages.length, 0);
      assert.match(state.reads[1], /runs\?head_sha=.*&page=2$/);
      assert.match(state.reads[3], /\/attempts\/2\/jobs\?.*&page=2$/);
    },
  );
});

for (const [name, options, reads] of [
  [
    "run page",
    { runPages: [Array(100).fill(run({ conclusion: "failure" })), []] },
    1,
  ],
  [
    "job page",
    { jobPages: [Array(100).fill({ name: "Other job" }), jobs(run())] },
    2,
  ],
  ["job lookup", { runPages: [[run(), run({ id: 102 })]], jobs: [] }, 2],
])
  test(`wait starts no further ${name} after its deadline`, () => {
    cli(
      options,
      (result, state) => {
        assert.equal(result.signal, null);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /CI wait timed out/);
        assert.equal(
          state.reads.length,
          reads,
          "no new GitHub request after expiry",
        );
      },
      reads,
    );
  });
