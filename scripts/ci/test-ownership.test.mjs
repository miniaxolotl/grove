import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";

const workflow = readFileSync(
  new URL("../../.github/workflows/ci.yml", import.meta.url),
  "utf8",
);

test("dependency security and runtime tests run in installed Quality, not dependency-free Admission", () => {
  const quality = workflow
    .split("  contracts-quality:\n")[1]
    .split("  image:\n")[0];
  const install = quality.indexOf("run: pnpm install --frozen-lockfile");
  const tests = quality.indexOf(
    "run: node --test scripts/dependencies/*.test.mjs",
  );
  assert.ok(install >= 0 && tests > install);
  assert.equal(
    readdirSync(new URL("./", import.meta.url)).some(
      (file) => file.startsWith("dependency-") && file.endsWith(".test.mjs"),
    ),
    false,
    "Admission discovers scripts/ci without installing dependencies",
  );
});

test("promotion tests belong to Admission and are excluded from the discovered Quality suite", () => {
  const admission = workflow
    .split("  promotion:\n")[1]
    .split("  ci-gate:\n")[0];
  const quality = workflow
    .split("  contracts-quality:\n")[1]
    .split("  image:\n")[0];
  assert.match(
    admission,
    /node --test scripts\/ci\/\*\.test\.mjs scripts\/release\/promotion\.test\.mjs/,
  );
  assert.match(quality, /for file in scripts\/release\/\*\.test\.mjs/);
  assert.match(
    quality,
    /\[\[ "\$file" != scripts\/release\/promotion\.test\.mjs \]\] \|\| continue/,
  );
  assert.doesNotMatch(
    quality,
    /run: node --test scripts\/release\/\*\.test\.mjs/,
  );
});

test("browser-free website units run once in Website Quality", () => {
  assert.equal(
    [...workflow.matchAll(/run: pnpm test:website:unit/g)].length,
    1,
  );
  const quality = workflow
    .split("  website-quality:\n")[1]
    .split("  extension:\n")[0];
  assert.match(quality, /run: pnpm test:website:unit/);
  const manifest = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  );
  assert.match(
    manifest.scripts["test:website:unit"],
    /--test-timeout=30000(?: |$)/,
    "Moving cases out of Playwright must retain its 30-second test deadline",
  );
});
