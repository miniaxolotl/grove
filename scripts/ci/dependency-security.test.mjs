import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { URL } from "node:url";
import test from "node:test";

const lock = readFileSync(
  new URL("../../pnpm-lock.yaml", import.meta.url),
  "utf8",
);
const atLeast = (version, minimum) =>
  version.localeCompare(minimum, "en", { numeric: true }) >= 0;
const safe = {
  minimatch: (v) => Number(v.split(".")[0]) < 7 || atLeast(v, "11.0.1"),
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
};

for (const [name, accepts] of Object.entries(safe)) {
  test(`locked ${name} versions exclude affected security ranges`, () => {
    const versions = new Set(
      [
        ...lock.matchAll(new RegExp(`^  ${name}@(\\d+\\.\\d+\\.\\d+):`, "gm")),
      ].map((match) => match[1]),
    );
    assert.ok(versions.size, `No ${name} package records found`);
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
          const range = pkg.dependencies?.zod;
          return range ? [{ path, range }] : [];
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
