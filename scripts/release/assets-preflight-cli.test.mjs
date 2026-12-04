import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { Buffer } from "node:buffer";
import { zipSync } from "fflate";
import test from "node:test";

const executable = `#!/usr/bin/env node
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path'),crypto=require('node:crypto'),a=process.argv.slice(2),file=process.env.ASSET_STATE,s=JSON.parse(fs.readFileSync(file));
s.calls.push([path.basename(process.argv[1]),...a]);fs.writeFileSync(file,JSON.stringify(s));
if(path.basename(process.argv[1])==='git') {
 if(a[0]==='rev-parse')console.log(process.env.RELEASE_SOURCE_SHA);
 else {assert.equal(a[0],'show');console.log('{}');}
} else {
 if(a[0]==='release' && a[1]==='upload') {
  s.uploads=(s.uploads??0)+1;if(s.superseded)s.staleWrites=(s.staleWrites??0)+1;
  const bytes=fs.readFileSync(a[3]);(s.assets??=[]).push({name:path.basename(a[3]),digest:'sha256:'+crypto.createHash('sha256').update(bytes).digest('hex')});
  fs.writeFileSync(file,JSON.stringify(s));process.exit(0);
 }
 if(a[0]==='api' && a[1]==='--method' && a[2]==='PATCH') {
  s.edits=(s.edits??0)+1;if(s.superseded)s.staleWrites=(s.staleWrites??0)+1;
  s.body=JSON.parse(fs.readFileSync(0,'utf8')).body;fs.writeFileSync(file,JSON.stringify(s));console.log('{}');process.exit(0);
 }
 assert.deepEqual(a.slice(0,6),['api','--hostname','github.com','--method','GET','--include']);
 const endpoint=a[6]; let result;
  if(endpoint.endsWith('/git/ref/heads/production')) {
    s.fences=(s.fences??0)+1;fs.writeFileSync(file,JSON.stringify(s));
     result={object:{sha:s.superseded || s.fences >= (s.staleAt??99) ? 'c'.repeat(40) : process.env.GITHUB_SHA}};
   }
  else if(endpoint.endsWith('/releases/tags/v1.2.3')) {
   s.releaseReads=(s.releaseReads??0)+1;if(s.releaseReads===s.supersedeAtReleaseRead)s.superseded=true;
   fs.writeFileSync(file,JSON.stringify(s));
   result={id:123,tag_name:'v1.2.3',draft:s.draft??false,target_commitish:s.wrongSource?'c'.repeat(40):process.env.RELEASE_SOURCE_SHA,body:s.body??'Owner notes'};
  }
  else {assert(endpoint.endsWith('/releases/123/assets?per_page=100&page=1'));result=s.conflict?[{name:'grove-chrome.zip',digest:'sha256:'+'0'.repeat(64)}]:s.assets??[];}
 console.log('HTTP/2.0 200 OK\\n\\n'+JSON.stringify(result));
}
`;

function fixture(options, check) {
  const cwd = mkdtempSync(join(tmpdir(), "grove-assets-preflight-"));
  try {
    for (const file of [
      "scripts/release/assets.mjs",
      "scripts/release/browser-versions.mjs",
      "scripts/ci/current-ref.mjs",
      "scripts/ci/github-json.mjs",
    ]) {
      const destination = join(cwd, file);
      mkdirSync(dirname(destination), { recursive: true });
      copyFileSync(file, destination);
    }
    symlinkSync(resolve("node_modules"), join(cwd, "node_modules"), "dir");
    const write = (file, data) => {
      const target = join(cwd, file);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, data);
    };
    write("package.json", JSON.stringify({ type: "module", version: "1.2.3" }));
    write(
      "scripts/release/impact-receipts.json",
      JSON.stringify({ targets: { downloads: { source: "d".repeat(40) } } }),
    );
    write("packages/browser-extension/package.json", "{}");
    const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const reports = [];
    for (const target of ["chrome", "edge", "firefox"]) {
      const bytes = Buffer.from(JSON.stringify({ version: "1.2.3" })),
        zip = zipSync({ "manifest.json": bytes });
      reports.push({
        target,
        sourceVersion: "1.2.3",
        sha256: hash(zip),
        files: { "manifest.json": hash(bytes) },
      });
      write(`packages/browser-extension/dist/grove-${target}.zip`, zip);
    }
    write(
      "packages/browser-extension/dist/packages.build.json",
      JSON.stringify(reports),
    );
    if (options.tamper)
      write("packages/browser-extension/dist/grove-firefox.zip", "tampered");
    const stateFile = join(cwd, "state.json");
    writeFileSync(stateFile, JSON.stringify({ calls: [], ...options }));
    mkdirSync(join(cwd, "bin"));
    writeFileSync(join(cwd, "bin/package.json"), '{"type":"commonjs"}');
    for (const name of ["git", "gh"])
      writeFileSync(join(cwd, "bin", name), executable, { mode: 0o700 });
    const execute = (args = ["preflight"]) =>
      spawnSync(process.execPath, ["scripts/release/assets.mjs", ...args], {
        cwd,
        encoding: "utf8",
        timeout: 15_000,
        env: {
          ...process.env,
          PATH: `${cwd}/bin:${process.env.PATH}`,
          ASSET_STATE: stateFile,
          GITHUB_ACTIONS: "true",
          GITHUB_REPOSITORY: "miniaxolotl/grove",
          GITHUB_REF: "refs/heads/production",
          GITHUB_REF_PROTECTED: "true",
          GITHUB_SHA: "b".repeat(40),
          RELEASE_SOURCE_SHA: "a".repeat(40),
          RELEASE_TAG: "v1.2.3",
          CI: "true",
          TMPDIR: cwd,
        },
      });
    check({
      execute,
      state: () => JSON.parse(readFileSync(stateFile)),
      configure: (patch) =>
        writeFileSync(
          stateFile,
          JSON.stringify({ ...JSON.parse(readFileSync(stateFile)), ...patch }),
        ),
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("actual downloads preflight reads built bytes and the release without writes, including retry", () => {
  fixture({}, ({ execute, state }) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = execute();
      assert.equal(result.status, 0, result.stderr);
    }
    assert.equal(
      state().calls.filter((a) => a.at(-1).includes("/releases/123/assets?"))
        .length,
      2,
    );
    assert(
      !state().calls.some((a) => a.includes("upload") || a.includes("PATCH")),
    );
  });
});

test("actual downloads preflight blocks changed ZIPs, release conflicts, wrong source and malformed notes", () => {
  for (const options of [
    { tamper: true },
    { conflict: true },
    { wrongSource: true },
    { draft: true },
    { body: "<!-- grove-downloads:start -->broken" },
  ])
    fixture(options, ({ execute, state }) => {
      const result = execute();
      assert.equal(result.status, 1);
      assert(
        !state().calls.some((a) => a.includes("upload") || a.includes("PATCH")),
      );
      assert.match(
        result.stderr,
        /integrity mismatch|different bytes|Release source mismatch|must already exist|markers/,
      );
    });
});

test("actual downloads preflight rejects supersession after the asset inventory read", () => {
  fixture({ staleAt: 3 }, ({ execute, state }) => {
    const result = execute();
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /superseded/);
    assert(
      state().calls.some((a) => a.at(-1).includes("/releases/123/assets?")),
    );
    assert(
      !state().calls.some((a) => a.includes("upload") || a.includes("PATCH")),
    );
  });
});

for (const [stage, read] of [
  ["asset upload", 2],
  ["release notes update", 15],
])
  test(`actual downloads publisher fences ${stage} after its last remote read`, () => {
    fixture({ supersedeAtReleaseRead: read }, ({ execute, state }) => {
      const result = execute([]);
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /superseded/);
      assert.equal(
        state().staleWrites ?? 0,
        0,
        "stale source performed a write",
      );
      assert.equal(state().uploads ?? 0, stage === "asset upload" ? 0 : 6);
      assert.equal(state().edits ?? 0, 0);
    });
  });

test("actual downloads publisher retains exact-byte replay and owner notes", () => {
  fixture({}, ({ execute, state }) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = execute([]);
      assert.equal(result.status, 0, result.stderr);
    }
    assert.equal(state().uploads, 6);
    assert.equal(state().edits, 1);
    assert.equal(state().staleWrites ?? 0, 0);
    assert.match(state().body, /^Owner notes/);
    assert.equal((state().body.match(/## Downloads/g) ?? []).length, 1);
  });
});

test("actual downloads replay rejects supersession during its final notes read", () => {
  fixture({}, ({ execute, state, configure }) => {
    const first = execute([]);
    assert.equal(first.status, 0, first.stderr);
    const before = state();
    configure({
      // Replay reads preflight, each existing asset, then the final notes.
      supersedeAtReleaseRead: before.releaseReads + before.assets.length + 2,
    });
    const replay = execute([]);
    assert.equal(replay.status, 1, replay.stderr);
    assert.match(replay.stderr, /superseded/);
    assert.equal(state().uploads, before.uploads);
    assert.equal(state().edits, before.edits);
    assert.equal(state().staleWrites ?? 0, 0);
  });
});
