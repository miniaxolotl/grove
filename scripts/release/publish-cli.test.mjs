import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import test from "node:test";

const source = "a".repeat(40);
const production = "b".repeat(40);
const packages = [
  "api",
  "mcp",
  "grove-opencode-plugin",
  "grove-claude-plugin",
  "grove-codex-plugin",
];

// Real publisher/packer/fence modules, isolated executables and files. No registry,
// GitHub, credential, retained checkout or application service is contacted.
const executable = `#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const name = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(process.env.SYNTHETIC_STATE, "utf8"));
const save = () => fs.writeFileSync(process.env.SYNTHETIC_STATE, JSON.stringify(state));
if (name === "git") {
  assert.deepEqual(args, ["rev-parse", "HEAD"]);
  console.log(process.env.RELEASE_SOURCE_SHA);
} else if (name === "gh") {
  assert.deepEqual(args, ["api", "--hostname", "github.com", "--method", "GET", "--include", "repos/miniaxolotl/grove/git/ref/heads/production"]);
  state.fences++;
  save();
  const sha = state.published.length >= state.supersedeAfter ? "c".repeat(40) : process.env.GITHUB_SHA;
  process.stdout.write("HTTP/2.0 " + (state.denyRead ? "403 Forbidden" : "200 OK") + "\\n\\n" + JSON.stringify({ object: { sha } }));
} else if (name === "pnpm") {
  assert.equal(args[0], "pack");
  assert.equal(args[1], "--pack-destination");
  const folder = path.join(args[2], "package");
  fs.mkdirSync(folder, {recursive: true});
  fs.copyFileSync("package.json", path.join(folder, "package.json"));
  execFileSync("tar", ["-czf", path.join(args[2], "synthetic.tgz"), "-C", args[2], "package"]);
} else if (name === "npm" && args[0] === "view") {
  const pkg = state.published.find(p => p.name === args[1]);
  if (pkg) console.log(pkg.integrity);
  else if (state.conflict === args[1]) console.log("sha512-conflict");
  else { console.error("E404"); process.exitCode = 1; }
} else if (name === "npm" && args[0] === "pack") {
  assert(args.includes("--ignore-scripts"));
  const destination = args[args.indexOf("--pack-destination") + 1];
  const bytes = fs.readFileSync("package.json");
  fs.writeFileSync(path.join(destination, "synthetic.tgz"), bytes);
  console.log(JSON.stringify([{filename: "synthetic.tgz"}]));
} else if (name === "npm" && args[0] === "publish") {
  assert.deepEqual(args.slice(2), ["--access", "public", "--ignore-scripts", "--provenance"]);
  const bytes = fs.readFileSync(args[1]);
  const pkg = JSON.parse(bytes);
  state.published.push({name: pkg.name + "@" + pkg.version, integrity: "sha512-" + crypto.createHash("sha512").update(bytes).digest("base64")});
  const lost = state.loseResponse;
  state.loseResponse = false;
  save();
  if (lost) { console.error("Synthetic lost publication response"); process.exitCode = 1; }
} else throw new Error("Unexpected synthetic executable call");
`;

function fixture(options, run) {
  const directory = mkdtempSync(join(tmpdir(), "grove-publish-fence-"));
  const bin = join(directory, "bin");
  mkdirSync(bin);
  for (const name of ["git", "gh", "npm", "pnpm"])
    writeFileSync(join(bin, name), executable, { mode: 0o700 });
  for (const file of [
    "scripts/publish.mjs",
    "scripts/release/pack.mjs",
    "scripts/release/publication.mjs",
    "scripts/ci/current-ref.mjs",
    "scripts/ci/github-json.mjs",
  ]) {
    const target = join(directory, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(new URL(`../../${file}`, import.meta.url), target);
  }
  writeFileSync(
    join(directory, "package.json"),
    JSON.stringify({ version: "1.2.3" }),
  );
  for (const name of packages) {
    const folder = join(directory, "packages", name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "package.json"),
      JSON.stringify({
        name: `@synthetic-grove/${name}`,
        version: "1.2.3",
        repository: {
          type: "git",
          url: "https://github.com/miniaxolotl/grove.git",
        },
      }),
    );
  }
  const statePath = join(directory, "state.json");
  const state = () => JSON.parse(readFileSync(statePath, "utf8"));
  writeFileSync(
    statePath,
    JSON.stringify({ published: [], fences: 0, supersedeAfter: 6, ...options }),
  );
  const execute = (args = []) =>
    spawnSync(process.execPath, ["scripts/publish.mjs", ...args], {
      cwd: directory,
      encoding: "utf8",
      timeout: 15_000,
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        TMPDIR: directory,
        CI: "true",
        GITHUB_ACTIONS: "true",
        GITHUB_REPOSITORY: "miniaxolotl/grove",
        GITHUB_REF: "refs/heads/production",
        GITHUB_REF_PROTECTED: "true",
        GITHUB_SHA: production,
        RELEASE_SOURCE_SHA: source,
        SYNTHETIC_STATE: statePath,
      },
    });
  try {
    run({ execute, state });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("actual publisher stops before the next package when production advances after confirmed publication", () => {
  fixture({ supersedeAfter: 1 }, ({ execute, state }) => {
    const result = execute();
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /superseded/);
    assert.deepEqual(
      state().published.map((p) => p.name),
      ["@synthetic-grove/api@1.2.3"],
    );
    assert.equal(state().fences, 2);
  });
});

test("already superseded or unavailable production authority prevents the first package write", () => {
  for (const options of [{ supersedeAfter: 0 }, { denyRead: true }])
    fixture(options, ({ execute, state }) => {
      const result = execute();
      assert.equal(result.status, 1, result.stderr);
      assert.equal(state().published.length, 0);
      assert.equal(state().fences, 1);
    });
});

test("matching production fences every package and exact-byte replay performs no writes", () => {
  fixture({}, ({ execute, state }) => {
    const first = execute();
    assert.equal(first.status, 0, first.stderr);
    assert.equal(state().published.length, 5);
    assert.equal(state().fences, 5);
    const replay = execute(["--verify-only"]);
    assert.equal(replay.status, 0, replay.stderr);
    assert.equal(JSON.parse(replay.stdout).packages.length, 5);
    assert.equal(state().published.length, 5);
    assert.equal(state().fences, 5);
  });
});

test("all-package integrity preflight and dry-run finish without a production mutation fence", () => {
  fixture(
    { conflict: "@synthetic-grove/grove-codex-plugin@1.2.3" },
    ({ execute, state }) => {
      const result = execute();
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /different contents/);
      assert.equal(state().published.length, 0);
      assert.equal(state().fences, 0);
    },
  );
  fixture({ supersedeAfter: 0 }, ({ execute, state }) => {
    const result = execute(["--dry-run"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal((result.stdout.match(/Would publish/g) ?? []).length, 5);
    assert.equal(state().published.length, 0);
    assert.equal(state().fences, 0);
  });
});

test("lost publication acknowledgement is reconciled on retry without repeating the accepted package", () => {
  fixture({ loseResponse: true }, ({ execute, state }) => {
    assert.equal(execute().status, 1);
    assert.equal(state().published.length, 1);
    const retry = execute();
    assert.equal(retry.status, 0, retry.stderr);
    assert.equal(state().published.length, 5);
    assert.equal(state().fences, 5);
    assert.equal(new Set(state().published.map((p) => p.name)).size, 5);
  });
});
