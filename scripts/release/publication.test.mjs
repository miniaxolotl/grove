import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import test from "node:test";
import { assertRepository, waitForPublication } from "./publication.mjs";

test("every published artifact identifies the provenance repository", () => {
  for (const name of [
    "api",
    "mcp",
    "grove-opencode-plugin",
    "grove-claude-plugin",
    "grove-codex-plugin",
  ]) {
    const pkg = JSON.parse(
      readFileSync(
        new URL(`../../packages/${name}/package.json`, import.meta.url),
        "utf8",
      ),
    );
    assert.doesNotThrow(() => assertRepository(pkg), name);
  }
  for (const repository of [
    undefined,
    { type: "git", url: "https://github.com/other/grove.git" },
  ]) {
    assert.throws(
      () => assertRepository({ name: "bad", repository }),
      /repository/,
    );
  }
});

test("registry readback tolerates propagation and fails closed on conflicts, provider errors and timeout", async () => {
  const artifact = { name: "package@1.2.0", integrity: "correct" };
  let elapsed = 0;
  const clock = {
    now: () => elapsed,
    wait: async (delay) => {
      elapsed += delay;
    },
  };
  const deadline = 365_100;
  await waitForPublication(artifact, deadline, {
    ...clock,
    lookup: () => (elapsed >= 360_000 ? "correct" : null),
  });
  assert.equal(elapsed, 360_000);
  const failWait = async () => {
    assert.fail("must not retry conflicts or provider errors");
  };
  await assert.rejects(
    waitForPublication(artifact, deadline, {
      lookup: () => "wrong",
      wait: failWait,
    }),
    /differs/,
  );
  await assert.rejects(
    waitForPublication(artifact, deadline, {
      lookup: () => {
        throw new Error("unavailable");
      },
      wait: failWait,
    }),
    /unavailable/,
  );
  await assert.rejects(
    waitForPublication({ ...artifact, name: "sibling@1.2.0" }, deadline, {
      ...clock,
      lookup: () => null,
    }),
    /not visible/,
  );
  assert.equal(elapsed, deadline);
});
