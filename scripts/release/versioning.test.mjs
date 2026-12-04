import assert from "node:assert/strict";
import test from "node:test";
import { upstreamVersioning } from "./test-fixtures/upstream-versioning.mjs";

for (const [message, path, expected] of [
  [
    "feature(memory): improve shared retrieval",
    "lib/memory/src/index.ts",
    "1.1.1",
  ],
  ["fix(cli): repair shared executable", "packages/mcp/src/cli.ts", "1.1.1"],
  [
    "fix(release): coordinate bundled packages\n\nRelease-As: 1.2.0",
    "release-please-config.json",
    "1.2.0",
  ],
]) {
  test(`coordinated release: ${message.split("\n")[0]}`, async () => {
    const { files, paths, proposals } = await upstreamVersioning({
      version: "1.1.0",
      message,
      path,
      bootstrap: true,
    });
    assert.equal(proposals.length, 1);
    for (const name of paths.filter(
      (name) => name.endsWith("package.json") || name.endsWith("plugin.json"),
    )) {
      assert.equal(JSON.parse(files[name]).version, expected, name);
    }
    for (const name of [
      ".claude-plugin/marketplace.json",
      ".agents/plugins/marketplace.json",
    ]) {
      assert.equal(
        JSON.parse(files[name]).plugins[0].source.version,
        expected,
        name,
      );
    }
    assert.equal(
      JSON.parse(files[".release-please-manifest.json"])["."],
      expected,
    );
    assert.ok(
      files["CHANGELOG.md"].includes(message.split("\n")[0].split(": ")[1]),
    );
    assert.ok(!files["CHANGELOG.md"].includes("historical release"));
  });
}
