import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";

const root = fileURLToPath(new URL("../../", import.meta.url));
const patched = {
  minimatch: "11.0.10",
  ws: "8.23.1",
  tar: "7.5.24",
  glob: "14.0.6",
  "cross-spawn": "7.1.0",
  zod: "4.6.7",
  "brace-expansion": "5.0.12",
  esbuild: "0.28.2",
  hono: "4.13.16",
  dompurify: "3.5.1",
};

function gate(t, keys = [], buildZod = "~4.6.7") {
  const cwd = mkdtempSync(join(tmpdir(), "grove-security-gate-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const folder of ["lib", "packages", "scripts/dependencies"])
    mkdirSync(join(cwd, folder), { recursive: true });
  for (let i = 0; i < 9; i++) {
    const path = join(cwd, `lib/fixture-${i}/package.json`);
    mkdirSync(dirname(path));
    writeFileSync(
      path,
      JSON.stringify(
        i === 8
          ? { devDependencies: { zod: buildZod } }
          : { dependencies: { zod: "~4.6.7" } },
      ),
    );
  }
  symlinkSync(join(root, "node_modules"), join(cwd, "node_modules"), "dir");
  copyFileSync(
    join(root, "scripts/dependencies/dependency-security.test.mjs"),
    join(cwd, "scripts/dependencies/dependency-security.test.mjs"),
  );
  const records = [
    ...Object.entries(patched).map(([name, version]) => `${name}@${version}`),
    ...keys,
  ];
  writeFileSync(
    join(cwd, "pnpm-lock.yaml"),
    `lockfileVersion: '9.0'\npackages:\n${records.map((key) => `  ${key}:\n    resolution: {integrity: sha512-fixture}\n`).join("")}snapshots: {}\n`,
  );
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return spawnSync(
    process.execPath,
    [
      "--test",
      "--test-reporter=tap",
      "scripts/dependencies/dependency-security.test.mjs",
    ],
    {
      cwd,
      env,
      encoding: "utf8",
      timeout: 15000,
    },
  );
}

test("actual security gate accepts the patched fixture", (t) => {
  const result = gate(t);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /# tests 11\b/);
});

test("actual security gate accepts quoted patched keys and build metadata", (t) => {
  const result = gate(t, [
    "'cross-spawn@6.0.7'",
    '"glob@14.0.6+fixture"',
    '"z\\u006fd@4.6.6+fixture"',
  ]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /# tests 11\b/);
});

test("actual security gate rejects an unsafe build-only Zod floor", (t) => {
  const result = gate(t, [], "~4.6.5");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /not ok \d+ - direct Zod manifests/);
});

for (const key of [
  '"minimatch@11.0.7"',
  "minimatch@11.0.8-rc.0",
  '"ws@8.22.0"',
  "ws@8.23.0-rc.0",
  '"tar@7.5.23"',
  "tar@7.5.24-rc.0",
  "'cross-spawn@7.0.6'",
  '"cross-spawn@6.0.6"',
  "'glob@14.0.5'",
  '"zod@4.6.5"',
  '"z\\u006fd@4.6.5"',
  "cross-spawn@7.1.0-rc.0",
  "glob@14.0.6-beta.0",
  "zod@4.6.6-rc.0",
  "zod@not-a-version",
  '"dompurify@3.4.17"',
  '"dompurify@3.4.18"',
  "dompurify@3.5.1-rc.0",
])
  test(`actual security gate rejects ${key} even with patched sibling records`, (t) => {
    const result = gate(t, [key]);
    assert.equal(
      result.status,
      1,
      "A vulnerable or unverifiable package record must not disappear from the gate",
    );
    assert.match(
      result.stdout,
      /not ok \d+ - locked .* versions exclude affected security ranges/,
    );
  });
