import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import test from "node:test";

// Run the real runtime probe, including its in-container JavaScript. Only Docker
// and HTTP are synthetic; accepting a wrong release identity must fail the CLI.
const docker = `#!/usr/bin/env node
const fs=require('node:fs'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const a=process.argv.slice(2),file=process.env.RUNTIME_STATE,s=JSON.parse(fs.readFileSync(file));
s.calls.push(a);fs.writeFileSync(file,JSON.stringify(s));
if(a.slice(0,2).join(' ')==='image inspect')console.log(JSON.stringify({User:'node',Labels:s.labels}));
else if(a[0]==='run')console.log('fixture-container');
else if(a[0]==='inspect')console.log('true');
else if(a[0]==='rm')assert.deepEqual(a,['rm','-f','fixture-container']);
else {
 assert.equal(a[0],'exec');assert.equal(a[1],'fixture-container');
 const prefix='globalThis.fetch=async url=>({ok:true,text:async()=>'+JSON.stringify('<script src="/_next/static/test.js"></script>')+',arrayBuffer:async()=>new Uint8Array([1]).buffer,json:async()=>('+JSON.stringify(s.identity)+')});\\n';
 const result=spawnSync(process.execPath,['--input-type=module','-e',prefix+a.at(-1)],{encoding:'utf8'});
 process.stdout.write(result.stdout);process.stderr.write(result.stderr);process.exit(result.status??1);
}
`;

function probe(identity, labels) {
  const directory = mkdtempSync(join(tmpdir(), "grove-runtime-cli-"));
  try {
    mkdirSync(join(directory, "bin"));
    writeFileSync(join(directory, "bin/docker"), docker, { mode: 0o700 });
    const state = join(directory, "state.json");
    writeFileSync(state, JSON.stringify({ calls: [], identity, labels }));
    const result = spawnSync(
      process.execPath,
      [
        resolve("scripts/testing/container-images.mjs"),
        "website",
        "fixture:website",
      ],
      {
        encoding: "utf8",
        timeout: 15_000,
        env: {
          ...process.env,
          PATH: `${directory}/bin:${process.env.PATH}`,
          RUNTIME_STATE: state,
        },
      },
    );
    assert(
      JSON.parse(readFileSync(state)).calls.some((a) => a[0] === "rm"),
      "Runtime must remove its container even when identity verification fails: " +
        result.stderr,
    );
    return result;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("website runtime rejects release source identity that differs from the image revision", () => {
  const source = "a".repeat(40);
  const labels = { "org.opencontainers.image.revision": source };
  for (const sourceSha of ["b".repeat(40), "development", undefined]) {
    const result = probe(
      { repository: "miniaxolotl/grove", sourceSha },
      labels,
    );
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(
      result.stderr,
      /Website release source must match the image revision/,
    );
  }
  const result = probe(
    { repository: "miniaxolotl/grove", sourceSha: source },
    labels,
  );
  assert.equal(result.status, 0, result.stderr);
});

test("unlabelled local website fixtures retain their development identity", () => {
  const result = probe({
    repository: "miniaxolotl/grove",
    sourceSha: "development",
  });
  assert.equal(result.status, 0, result.stderr);
});
