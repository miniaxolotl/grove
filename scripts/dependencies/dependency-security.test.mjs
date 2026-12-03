import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { URL } from "node:url";
import test from "node:test";

// Quality installs dependencies; reuse the pinned release tooling's parsers.
const require = createRequire(import.meta.url);
const releaseRequire = createRequire(require.resolve("release-please"));
const { parse } = releaseRequire("yaml");
const { gte: atLeast, valid } = releaseRequire("semver");

const lock = readFileSync(
  new URL("../../pnpm-lock.yaml", import.meta.url),
  "utf8",
);
// pnpm package keys may be quoted or contain prerelease/build metadata. Inspect
// all relevant records so a patched sibling cannot hide an unsafe version.
const { packages } = parse(lock);
assert.ok(packages, "Missing lockfile package records");
const packageKeys = Object.keys(packages);
const safe = {
  minimatch: (v) => Number(v.split(".")[0]) < 7 || atLeast(v, "11.0.8"),
  glob: (v) => Number(v.split(".")[0]) < 9 || atLeast(v, "14.0.6"),
  "cross-spawn": (v) =>
    Number(v.split(".")[0]) === 6 ? atLeast(v, "6.0.7") : atLeast(v, "7.1.0"),
  zod: (v) => atLeast(v, "4.6.6"),
  "brace-expansion": (v) =>
    atLeast(
      v,
      { 1: "1.1.21", 2: "2.1.7", 3: "3.0.9" }[v.split(".")[0]] ?? "5.0.12",
    ),
  esbuild: (v) => atLeast(v, "0.28.1"),
  hono: (v) => atLeast(v, "4.13.16"),
  ws: (v) => atLeast(v, "8.23.0"),
  // GHSA-ph3c-p786-j4rp has a compatible v7 backport. Other tar advisories
  // require v8's incompatible stream API migration and remain audit findings.
  tar: (v) => atLeast(v, "7.5.24"),
  // 3.4.18 fixes only one reparse shape; qualify the complete upstream fix.
  dompurify: (v) => atLeast(v, "3.5.1"),
};

for (const [name, accepts] of Object.entries(safe)) {
  const scope = name === "tar" ? " for GHSA-ph3c-p786-j4rp only" : "";
  test(`locked ${name} versions exclude affected security ranges${scope}`, () => {
    const versions = new Set(
      packageKeys
        .filter((key) => key.startsWith(`${name}@`))
        .map((key) => key.slice(name.length + 1)),
    );
    assert.ok(versions.size, `No ${name} package records found`);
    for (const version of versions) {
      assert.ok(valid(version), `Invalid ${name} package version: ${version}`);
    }
    assert.deepEqual(
      [...versions].filter((version) => !accepts(version)),
      [],
    );
  });
}

test("direct Zod manifests declare the patched floor without relying on workspace overrides", () => {
  const manifests = ["lib", "packages", "scripts"].flatMap((directory) =>
    readdirSync(new URL(`../../${directory}/`, import.meta.url), {
      withFileTypes: true,
    })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) => {
        const path = `${directory}/${entry.name}/package.json`;
        try {
          const pkg = JSON.parse(
            readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"),
          );
          // Bundled integrations declare build-only Zod too; moving a dependency
          // out of the consumer graph must not drop its build-time security floor.
          return [pkg.dependencies?.zod, pkg.devDependencies?.zod]
            .filter(Boolean)
            .map((range) => ({ path, range }));
        } catch (error) {
          if (error.code === "ENOENT") return [];
          throw error;
        }
      }),
  );
  assert.equal(manifests.length, 9);
  for (const { path, range } of manifests) {
    assert.match(range, /^[~^]?\d+\.\d+\.\d+$/, path);
    assert.ok(
      atLeast(range.replace(/^[~^]/, ""), "4.6.6"),
      `${path}: ${range}`,
    );
  }
});
