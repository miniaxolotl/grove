import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import process from "node:process";
import test from "node:test";
import { fileURLToPath, URL } from "node:url";
import * as selection from "./selection.mjs";

const policy = JSON.parse(
  readFileSync(new URL("./job-policy.json", import.meta.url), "utf8"),
);
const read = (path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
function scope(selected) {
  assert.equal(typeof selection.imageScope, "function");
  return selection.imageScope(policy, selected);
}

test("website runtime inputs select and require container qualification before merge", () => {
  for (const path of [
    "packages/website/src/app/page.tsx",
    "packages/website/next.config.ts",
    "packages/website/public/release.json",
    "packages/website/public/removed.svg",
    "packages/website/tests/discovery.spec.ts",
  ]) {
    const selected = selection.classify(policy, [path]);
    assert.equal(selected.image, true, path);
    assert.equal(scope(selected), "website", path);
    const needs = {
      changes: {
        result: "success",
        outputs: { selection: JSON.stringify(selected) },
      },
      documentation: { result: "success" },
      promotion: { result: "success" },
      ...Object.fromEntries(
        policy.jobs.map((job) => [
          job,
          { result: selected[job] ? "success" : "skipped" },
        ]),
      ),
    };
    assert.equal(selection.evaluateGate(policy, needs), true);
    for (const result of ["skipped", "failure", "cancelled", undefined])
      assert.throws(() =>
        selection.evaluateGate(policy, { ...needs, image: { result } }),
      );
  }
});

test("only unambiguous website families narrow images; shared, mixed and full source stay complete", () => {
  for (const paths of [
    [],
    ["unknown"],
    ["Dockerfile"],
    [".dockerignore"],
    ["pnpm-lock.yaml"],
    ["packages/website/package.json"],
    ["packages/api/src/server.ts"],
    ["packages/mcp/src/index.ts"],
    ["packages/grove-opencode-plugin/src/index.ts"],
    ["lib/shared/src/contracts.ts"],
    ["scripts/build.mjs"],
    ["ops/languagetool/Dockerfile"],
    ["packages/website/public/brand/icon.svg"],
    [
      "packages/website/src/page.tsx",
      "packages/browser-extension/src/index.ts",
    ],
  ])
    assert.equal(
      scope(selection.classify(policy, paths)),
      "full",
      paths.join(","),
    );
  for (const event of ["push", "workflow_dispatch"])
    assert.equal(
      scope(
        selection.selectEvent(policy, event, "", false, [
          "packages/website/src/page.tsx",
        ]),
      ),
      "full",
    );
  for (const paths of [
    ["documentation/images.md"],
    ["packages/browser-extension/src/index.ts"],
  ])
    assert.equal(scope(selection.classify(policy, paths)), "none");
  assert.equal(
    scope(
      selection.selectEvent(policy, "pull_request", "production", false, []),
    ),
    "none",
  );
  assert.equal(
    scope(selection.selectEvent(policy, "workflow_dispatch", "", true, [])),
    "none",
  );
});

test("image scope rejects missing, extra or nonboolean selection instead of narrowing", () => {
  const selected = selection.classify(policy, [
    "packages/website/src/page.tsx",
  ]);
  for (const value of [
    null,
    [],
    {},
    { ...selected, image: "true" },
    { ...selected, unknown: true },
  ])
    assert.throws(() => scope(value));
  const missing = { ...selected };
  delete missing.contracts;
  assert.throws(() => scope(missing));
  const future = { ...policy, jobs: [...policy.jobs, "future-lane"] };
  assert.equal(
    selection.imageScope(future, { ...selected, "future-lane": true }),
    "full",
  );
});

test("actual image scope CLI emits only validated constant scope values", () => {
  for (const [paths, expected] of [
    [["packages/website/src/page.tsx"], "website"],
    [[], "full"],
    [["documentation/images.md"], "none"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["scripts/ci/selection.mjs", "image-scope"],
      {
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          GITHUB_OUTPUT: "",
          SELECTION_JSON: JSON.stringify(selection.classify(policy, paths)),
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), `scope=${expected}`);
  }
  for (const value of ["{", "null", '{"image":"true"}']) {
    const result = spawnSync(
      process.execPath,
      ["scripts/ci/selection.mjs", "image-scope"],
      {
        encoding: "utf8",
        timeout: 10_000,
        env: { ...process.env, GITHUB_OUTPUT: "", SELECTION_JSON: value },
      },
    );
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
  }
});

test("image scope appends validated GitHub output and leaves it untouched on invalid input", () => {
  const directory = mkdtempSync(join(tmpdir(), "grove-image-output-"));
  const output = join(directory, "github-output");
  try {
    writeFileSync(output, "existing=preserved\n");
    let expected = "existing=preserved\n";
    for (const [paths, value] of [
      [["packages/website/next.config.ts"], "website"],
      [["Dockerfile"], "full"],
      [["documentation/README.md"], "none"],
    ]) {
      const result = spawnSync(
        process.execPath,
        ["scripts/ci/selection.mjs", "image-scope"],
        {
          encoding: "utf8",
          timeout: 10_000,
          env: {
            ...process.env,
            GITHUB_OUTPUT: output,
            SELECTION_JSON: JSON.stringify(selection.classify(policy, paths)),
          },
        },
      );
      assert.equal(result.status, 0, result.stderr);
      expected += `scope=${value}\n`;
      assert.equal(readFileSync(output, "utf8"), expected);
    }
    const result = spawnSync(
      process.execPath,
      ["scripts/ci/selection.mjs", "image-scope"],
      {
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          GITHUB_OUTPUT: output,
          SELECTION_JSON: '{"image":"website\\nscope=full"}',
        },
      },
    );
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.equal(readFileSync(output, "utf8"), expected);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("actual classifier reads deleted website inputs and both sides of a cross-family rename", () => {
  const directory = mkdtempSync(join(tmpdir(), "grove-image-diff-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: directory, encoding: "utf8" }).trim();
  const classify = (base, head) => {
    const result = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("./selection.mjs", import.meta.url)), "classify"],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: "pull_request",
          GITHUB_BASE_REF: "development",
          BASE_SHA: base,
          HEAD_SHA: head,
          PROMOTION_PR: "",
          GITHUB_OUTPUT: "",
        },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout.trim().slice("selection=".length));
  };
  try {
    git("init", "-q");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.invalid");
    git("config", "commit.gpgsign", "false");
    git("config", "core.hooksPath", "/dev/null");
    mkdirSync(join(directory, "packages", "website", "public"), {
      recursive: true,
    });
    mkdirSync(join(directory, "packages", "api"), { recursive: true });
    writeFileSync(
      join(directory, "packages", "website", "public", "removed.svg"),
      "fixture",
    );
    writeFileSync(
      join(directory, "packages", "website", "public", "moved.txt"),
      "fixture",
    );
    git("add", ".");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    git("rm", "packages/website/public/removed.svg");
    git("commit", "-qm", "delete website input");
    const deleted = git("rev-parse", "HEAD");
    const selected = classify(base, deleted);
    assert.equal(selected.image, true);
    assert.equal(scope(selected), "website");
    git("mv", "packages/website/public/moved.txt", "packages/api/moved.txt");
    git("commit", "-qm", "move across families");
    const mixed = classify(deleted, git("rev-parse", "HEAD"));
    assert(mixed.website && mixed.contracts && mixed.image);
    assert.equal(scope(mixed), "full");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function shellFixture(args, check, failure = {}) {
  const directory = mkdtempSync(join(tmpdir(), "grove-image-selection-"));
  const bin = join(directory, "bin");
  const scripts = join(directory, "scripts", "testing");
  const log = join(directory, "calls.jsonl");
  const state = join(directory, "images.json");
  mkdirSync(bin);
  mkdirSync(scripts, { recursive: true });
  writeFileSync(log, "");
  writeFileSync(state, "[]");
  copyFileSync(
    new URL("../testing/verify-images.sh", import.meta.url),
    join(scripts, "verify-images.sh"),
  );
  for (const name of ["docker", "node"])
    writeFileSync(
      join(bin, name),
      `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
fs.appendFileSync(process.env.FIXTURE_LOG, JSON.stringify({name,args}) + "\\n");
if(name === "node" && args[1] === process.env.FAIL_COMPONENT) process.exit(1);
if(name === "docker") {
  let images = JSON.parse(fs.readFileSync(process.env.FIXTURE_IMAGES));
  if(args[0] === "build") {
    const component = args[args.indexOf("--target") + 1];
    const fails = component === process.env.FAIL_BUILD;
    if(!fails || process.env.EXPORT_BEFORE_FAILURE === "true")
      images.push(args[args.indexOf("--tag") + 1]);
    fs.writeFileSync(process.env.FIXTURE_IMAGES, JSON.stringify(images));
    if(fails) process.exit(42);
  }
  if(args[0] === "image" && ["inspect", "ls"].includes(args[1]) && args.some(arg => arg.includes("-" + process.env.FAIL_INSPECT + ":"))) process.exit(44);
  if(args[0] === "image" && args[1] === "inspect")
    process.exit(images.includes(args[2]) ? 0 : 1);
  if(args[0] === "image" && args[1] === "ls") {
    const reference = args[args.indexOf("--filter") + 1].slice("reference=".length);
    if(images.includes(reference)) console.log("fixture-image-id");
  }
  if(args[0] === "image" && args[1] === "rm") {
    if(args.slice(2).some(image => image.includes("-" + process.env.FAIL_CLEANUP + ":"))) process.exit(43);
    images = images.filter(image => !args.slice(2).includes(image));
    fs.writeFileSync(process.env.FIXTURE_IMAGES, JSON.stringify(images));
  }
}
`,
      { mode: 0o700 },
    );
  try {
    const result = spawnSync(
      "bash",
      [join(scripts, "verify-images.sh"), ...args],
      {
        cwd: directory,
        encoding: "utf8",
        timeout: 10_000,
        env: {
          ...process.env,
          PATH: `${bin}${delimiter}${process.env.PATH}`,
          FIXTURE_LOG: log,
          FIXTURE_IMAGES: state,
          FAIL_COMPONENT: failure.runtime ?? "",
          FAIL_BUILD: failure.build ?? "",
          EXPORT_BEFORE_FAILURE: String(failure.exported ?? false),
          FAIL_CLEANUP: failure.cleanup ?? "",
          FAIL_INSPECT: failure.inspect ?? "",
        },
      },
    );
    const calls = readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    check(result, calls, JSON.parse(readFileSync(state, "utf8")));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("actual runtime shell builds and smokes only requested targets, preserving default full behavior", () => {
  for (const [args, expected] of [
    [[], ["api", "mcp", "website"]],
    [["website"], ["website"]],
    [
      ["mcp", "website"],
      ["mcp", "website"],
    ],
  ])
    shellFixture(args, (result, calls) => {
      assert.equal(result.status, 0, result.stderr);
      const builds = calls.filter(
        (call) => call.name === "docker" && call.args[0] === "build",
      );
      assert.deepEqual(
        builds.map(({ args }) => args[args.indexOf("--target") + 1]),
        expected,
      );
      assert.deepEqual(
        calls.filter((call) => call.name === "node").map(({ args }) => args[1]),
        expected,
      );
      const cleanup = calls.filter(
        (call) => call.name === "docker" && call.args[1] === "rm",
      );
      assert.deepEqual(
        cleanup.flatMap(({ args }) => args.slice(2)),
        builds.map(({ args }) => args[args.indexOf("--tag") + 1]),
      );
    });
});

test("runtime shell rejects every invalid target before Docker effects and cleans failed qualification", () => {
  for (const args of [
    ["unknown"],
    ["website", "api", "unknown"],
    ["website", "website"],
    ["--push"],
    [""],
  ])
    shellFixture(args, (result, calls) => {
      assert.equal(result.status, 1, result.stderr);
      assert.deepEqual(calls, []);
    });
  shellFixture(
    ["website", "api"],
    (result, calls) => {
      assert.equal(result.status, 1, result.stderr);
      assert.equal(calls.filter((call) => call.args[0] === "build").length, 1);
      assert.equal(calls.at(-1).args[0], "image");
      assert.equal(calls.at(-1).args[1], "rm");
    },
    { runtime: "website" },
  );
});

test("runtime shell removes images exported by a failed build and preserves its failure", () => {
  for (const exported of [false, true])
    shellFixture(
      ["website", "api", "mcp"],
      (result, calls, remaining) => {
        assert.equal(result.status, 42, result.stderr);
        assert.deepEqual(
          remaining,
          [],
          "Partial builds must not leave fixture tags",
        );
        assert.equal(calls.filter(({ args }) => args[0] === "build").length, 2);
        assert.deepEqual(
          calls
            .filter(({ name }) => name === "node")
            .map(({ args }) => args[1]),
          ["website"],
        );
      },
      { build: "api", exported },
    );
});

test("runtime cleanup attempts every image after a removal fails without masking build failure", () => {
  for (const build of ["", "mcp"])
    shellFixture(
      ["website", "api", "mcp"],
      (result, calls, remaining) => {
        assert.equal(result.status, build ? 42 : 1, result.stderr);
        const removals = calls.filter(({ args }) => args[1] === "rm");
        assert.equal(
          removals.length,
          3,
          "One failed removal must not prevent the others",
        );
        assert.equal(remaining.length, 1);
        assert.match(remaining[0], /-website:local$/);
      },
      { build, exported: true, cleanup: "website" },
    );
});

test("runtime cleanup fails when image discovery fails and still attempts later images", () => {
  for (const build of ["", "mcp"])
    shellFixture(
      ["website", "api", "mcp"],
      (result, calls, remaining) => {
        assert.equal(result.status, build ? 42 : 1, result.stderr);
        assert.match(result.stderr, /Unable to verify fixture image cleanup/);
        assert.equal(calls.filter(({ args }) => args[1] === "rm").length, 2);
        assert.equal(remaining.length, 1);
        assert.match(remaining[0], /-website:local$/);
      },
      { build, exported: true, inspect: "website" },
    );
});

test("workflow uses validated scope to keep full source checks and narrow website-only runtime checks", () => {
  const image = read(".github/workflows/ci.yml").split("\n  image:\n")[1];
  assert.match(image, /id: images/);
  assert.match(image, /run: node scripts\/ci\/selection\.mjs image-scope/);
  assert.match(
    image,
    /SELECTION_JSON: \$\{\{ needs\.changes\.outputs\.selection \}\}/,
  );
  assert.equal(
    (image.match(/if: steps\.images\.outputs\.scope == 'full'/g) ?? []).length,
    3,
  );
  assert.match(
    image,
    /if: steps\.images\.outputs\.scope == 'website'[\s\S]*run: bash scripts\/testing\/verify-images\.sh website/,
  );
  assert.match(image, /push: false/);
  assert.match(image, /run: bash ops\/languagetool\/verify\.sh/);
  const docker = read("Dockerfile");
  assert.match(docker, /FROM build AS website-build/);
  assert.match(docker, /RUN pnpm build:website/);
  assert.match(docker, /COPY --from=website-build[^\n]*\.next\/standalone/);
  assert.match(docker, /FROM api AS production/);
});
