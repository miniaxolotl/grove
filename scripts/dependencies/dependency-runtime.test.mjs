import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import test from "node:test";

const require = createRequire(import.meta.url);
// Resolve installed consumers, not a second install of the patched packages.
const releaseRequire = createRequire(require.resolve("release-please"));
const sdkRequire = createRequire(
  require.resolve("@modelcontextprotocol/sdk/client/stdio.js"),
);
const { globSync } = releaseRequire("glob");
const spawn = sdkRequire("cross-spawn");

test("installed glob caps ignore brace expansion at the same bound as primary patterns", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "grove-glob-bound-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  let names = [""];
  for (const choices of ["ab", "cd", "ef", "gh"])
    names = names.flatMap((name) =>
      [...choices].map((letter) => name + letter),
    );
  for (const name of names) writeFileSync(join(cwd, name), "fixture\n");
  const pattern = "{a,b}{c,d}{e,f}{g,h}";
  const primary = globSync(pattern, { cwd, braceExpandMax: 8 });
  const remaining = globSync("*", { cwd, ignore: pattern, braceExpandMax: 8 });
  assert.equal(primary.length, 8);
  assert.equal(
    remaining.length,
    8,
    "Ignore must honor the caller's bound rather than expand all 16 alternatives",
  );
  assert(remaining.every((name) => !primary.includes(name)));
  assert.deepEqual(globSync("*", { cwd, ignore: pattern }), []);
});

test("installed glob preserves ordinary source selection and nested ignores", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "grove-glob-files-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const folder of ["src", "ignored/nested"])
    mkdirSync(join(cwd, folder), { recursive: true });
  for (const file of [
    "src/entry.js",
    "src/entry.js.map",
    "ignored/nested/omit.js.map",
  ])
    writeFileSync(join(cwd, file), "fixture\n");
  assert.deepEqual(globSync("**/*.js.map", { cwd, ignore: ["ignored/**"] }), [
    "src/entry.js.map",
  ]);
});

test("SDK's installed spawn preserves literal arguments without a shell", () => {
  const args = [
    "",
    "two words",
    'a"b',
    "a'b",
    "&echo not-a-command",
    "%PATH%",
    "!VALUE!",
    "^caret",
    "line\nbreak",
    "français 日本語",
  ];
  const result = spawn.sync(
    process.execPath,
    [
      "-e",
      "process.stdout.write(JSON.stringify(process.argv.slice(1)))",
      ...args,
    ],
    {
      shell: false,
      encoding: "utf8",
      timeout: 10000,
    },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.ifError(result.error);
  assert.deepEqual(JSON.parse(result.stdout), args);
  // This is the host's argv contract, not execution of Windows cmd.exe exploits.
});

test("the API's installed Zod retains constrained collection validation", () => {
  const apiRequire = createRequire(
    new URL("../../packages/api/package.json", import.meta.url),
  );
  const { z } = apiRequire("zod");
  const schema = z.array(z.string()).max(2);
  assert.deepEqual(schema.parse(["one", "two"]), ["one", "two"]);
  assert.equal(schema.safeParse(["one", "two", "three"]).success, false);
  assert.equal(schema.safeParse([1]).success, false);
});
