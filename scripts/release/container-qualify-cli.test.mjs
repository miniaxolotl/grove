import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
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

// Exercise the real qualification CLI with isolated Docker/GitHub executables.
// Runtime invocation is recorded here; actual container probes are separate.
const executable = `#!/usr/bin/env node
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), name = path.basename(process.argv[1]), file = process.env.QUALIFY_STATE;
const s = JSON.parse(fs.readFileSync(file)), save = () => fs.writeFileSync(file, JSON.stringify(s));
const fail = (message) => { console.error(message); process.exit(1); };
if(name === 'git') { assert.deepEqual(args, ['rev-parse','HEAD']); console.log(process.env.RELEASE_SOURCE_SHA); }
else if(name === 'gh') {
  assert.deepEqual(args, ['api','--hostname','github.com','--method','GET','--include','repos/miniaxolotl/grove/git/ref/heads/production']);
  s.fences++; save();
  console.log('HTTP/2.0 200 OK\\n\\n'+JSON.stringify({object:{sha:s.fences >= (s.staleAt ?? 99) ? 'c'.repeat(40) : process.env.GITHUB_SHA}}));
} else if(name === 'docker') {
  s.calls.push(args); save();
  if(args.slice(0,3).join(' ') === 'buildx imagetools inspect') {
    if(s.inspectError) fail(s.inspectError.replaceAll('{ref}', args[3]).replaceAll('{canonicalRef}', args[3].startsWith('miniaxolotl/') ? 'docker.io/'+args[3] : args[3]));
    if(s.outage) fail('unauthorized');
    const component = args[3].match(/grove-?(api|mcp|website|languagetool)?[:@]/)?.[1] ?? 'api';
    if(s.existing || s.existingComponent === component) console.log('sha256:'+(s.conflict && args[3].includes(':v') ? '2' : '1').repeat(64));
    else fail('manifest unknown');
  } else if(args.slice(0,2).join(' ') === 'buildx build') {
    assert(args.includes('--load')); assert(args.includes('--provenance=false')); assert(args.includes('--sbom=false'));
    assert(!args.includes('--push')); const ref=args[args.indexOf('--tag')+1];
    assert(/^grove-preflight-[a-f0-9-]+:(api|mcp|website|languagetool)$/.test(ref));
    s.local.push(ref); save(); if(s.buildFailure) fail('build failed after export');
  } else if(args.slice(0,2).join(' ') === 'image inspect') {
    const component = args[2].split(':').at(-1).match(/^(api|mcp|website|languagetool)$/)?.[1] ?? args[2].match(/grove-(api|mcp|website|languagetool)@/)?.[1] ?? 'api';
    console.log(JSON.stringify({'org.opencontainers.image.revision':s.badLabel ? 'c'.repeat(40) : process.env.RELEASE_SOURCE_SHA,'org.opencontainers.image.source':'https://github.com/miniaxolotl/grove','org.opencontainers.image.title':'grove-'+component}));
  } else if(args.slice(0,3).join(' ') === 'image rm --force') {
    if(s.cleanupFailure) fail('cleanup failed'); s.local=s.local.filter(ref=>ref!==args[3]); save();
  } else if(args[0] === 'pull') assert(s.existing || s.existingComponent);
  else fail('Unexpected Docker effect '+args.join(' '));
} else fail('Unexpected executable');
`;

function fixture(options, check) {
  const cwd = mkdtempSync(join(tmpdir(), "grove-qualify-cli-"));
  try {
    mkdirSync(join(cwd, "bin"));
    for (const name of ["git", "gh", "docker"])
      writeFileSync(join(cwd, "bin", name), executable, { mode: 0o700 });
    mkdirSync(join(cwd, "scripts/testing"), { recursive: true });
    writeFileSync(
      join(cwd, "scripts/testing/container-images.mjs"),
      `import fs from 'node:fs'; import process from 'node:process'; const file=process.env.QUALIFY_STATE,s=JSON.parse(fs.readFileSync(file)); s.probes.push(process.argv.slice(2));fs.writeFileSync(file,JSON.stringify(s));if(s.runtimeFailure)throw Error('runtime failed');`,
    );
    writeFileSync(
      join(cwd, "website-image-env.json"),
      JSON.stringify({ SITE_URL: "https://grovenote.app" }),
    );
    const path = join(cwd, "state.json");
    writeFileSync(
      path,
      JSON.stringify({
        calls: [],
        probes: [],
        local: [],
        fences: 0,
        ...options,
      }),
    );
    const state = () => JSON.parse(readFileSync(path));
    const execute = (args = ["qualify"]) =>
      spawnSync(
        process.execPath,
        [resolve("scripts/release/container-images.mjs"), ...args],
        {
          cwd,
          encoding: "utf8",
          timeout: 15_000,
          env: {
            ...process.env,
            PATH: `${cwd}/bin:${process.env.PATH}`,
            QUALIFY_STATE: path,
            GITHUB_REPOSITORY: "miniaxolotl/grove",
            GITHUB_REF: "refs/heads/production",
            GITHUB_REF_PROTECTED: "true",
            GITHUB_SHA: "b".repeat(40),
            RELEASE_SOURCE_SHA: "a".repeat(40),
            RELEASE_TAG: "v1.2.3",
          },
        },
      );
    check({ state, execute, cwd });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("actual qualification CLI builds and probes four local images, cleans them and writes no release outputs", () => {
  fixture({}, ({ execute, state, cwd }) => {
    const result = execute();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(state().probes.length, 4);
    assert.equal(state().local.length, 0);
    assert.equal(state().fences, 6);
    assert(!existsSync(join(cwd, "container-images.json")));
    assert(
      !state().calls.some(
        (args) => args.includes("--push") || args.includes("create"),
      ),
    );
    const count = state().calls.length;
    assert.equal(execute().status, 0);
    assert.equal(state().local.length, 0);
    assert(
      state().calls.length > count,
      "Replay must recheck, not trust an old receipt",
    );
  });
});

test("qualification CLI reuses verified immutable images without builds or mirrors", () => {
  fixture({ existing: true }, ({ execute, state }) => {
    const result = execute();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(state().probes.length, 4);
    assert.equal(state().local.length, 0);
    assert(
      !state().calls.some((a) => a.includes("build") || a.includes("create")),
    );
  });
});

test("a bad reusable image stops qualification before any missing image builds", () => {
  for (const options of [{ badLabel: true }, { runtimeFailure: true }])
    fixture(
      { existingComponent: "languagetool", ...options },
      ({ execute, state }) => {
        const result = execute();
        assert.equal(result.status, 1);
        assert(
          !state().calls.some(
            (a) => a.includes("build") || a.includes("create"),
          ),
        );
        assert.equal(state().local.length, 0);
        assert.equal(state().probes.length, options.badLabel ? 0 : 1);
      },
    );
});

test("qualification rejects invalid commands and failed authority/registry before local builds", () => {
  for (const options of [
    { outage: true },
    { existing: true, conflict: true },
    { staleAt: 1 },
  ])
    fixture(options, ({ execute, state }) => {
      assert.equal(execute().status, 1);
      assert.equal(state().probes.length, 0);
      assert.equal(state().local.length, 0);
      assert(!state().calls.some((a) => a.includes("build")));
    });
  fixture({}, ({ execute, state }) => {
    for (const args of [["wrong"], ["qualify", "--push"]])
      assert.equal(execute(args).status, 1);
    assert.equal(state().calls.length, 0);
  });
});

test("registry tooling failures containing not found cannot qualify as missing images", () => {
  for (const inspectError of [
    'error getting credentials - err: exec: "docker-credential-missing": executable file not found in $PATH, out: ``',
    "ERROR: failed to do request: proxy not found",
    "ERROR: another-registry/image:tag: not found",
    "ERROR: {ref}: not found\nerror getting credentials: unavailable",
  ])
    fixture({ inspectError }, ({ execute, state }) => {
      const result = execute();
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /Registry inspection failed/);
      assert.equal(state().calls.length, 1);
      assert.equal(state().probes.length, 0);
    });
});

test("an explicit missing-manifest response for the inspected ref permits local qualification", () => {
  for (const inspectError of [
    "ERROR: {ref}: not found",
    "ERROR: {canonicalRef}: not found",
    "ERROR: {ref}: manifest unknown",
    "manifest unknown",
    "no such manifest",
  ])
    fixture({ inspectError }, ({ execute, state }) => {
      const result = execute();
      assert.equal(result.status, 0, result.stderr);
      assert.equal(state().probes.length, 4);
      assert.equal(state().local.length, 0);
    });
});

test("failed build exports and runtime/label failures clean their exact local tag", () => {
  for (const options of [
    { buildFailure: true },
    { runtimeFailure: true },
    { badLabel: true },
  ])
    fixture(options, ({ execute, state }) => {
      assert.equal(execute().status, 1);
      assert.equal(state().local.length, 0);
      assert.equal(state().calls.filter((a) => a.includes("build")).length, 1);
      assert.equal(state().calls.filter((a) => a[1] === "rm").length, 1);
    });
});

test("cleanup failure fails qualification and does not mask a preceding build failure", () => {
  for (const buildFailure of [false, true])
    fixture({ cleanupFailure: true, buildFailure }, ({ execute, state }) => {
      const result = execute();
      assert.equal(result.status, 1);
      assert.equal(state().local.length, 1);
      if (buildFailure) {
        assert.match(result.stderr, /build failed after export/);
        assert.match(result.stderr, /cleanup also failed/);
      } else assert.match(result.stderr, /cleanup failed/);
    });
});

test("supersession between images or after the last probe rejects preflight", () => {
  for (const staleAt of [3, 6])
    fixture({ staleAt }, ({ execute, state }) => {
      const result = execute();
      assert.equal(result.status, 1);
      assert.match(result.stderr, /superseded/);
      assert.equal(state().local.length, 0);
      assert.equal(state().probes.length, staleAt === 3 ? 1 : 4);
    });
});
