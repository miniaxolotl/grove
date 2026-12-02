import assert from "node:assert/strict";
import process from "node:process";
import { test } from "node:test";
import { hostJson } from "../testing/host-json.mjs";

test("native host JSON survives immediate exit after a large stdout write", async () => {
  const result = await hostJson(
    process.execPath,
    [
      "-e",
      `process.stdout.write(JSON.stringify({ data: "x".repeat(600000) })); process.exit(0);`,
    ],
    { timeoutMs: 5000 },
  );
  assert.equal(result.data.length, 600000);
});

test("native host JSON rejects failed commands and malformed output", async () => {
  await assert.rejects(
    hostJson(process.execPath, ["-e", "process.exit(3)"], { timeoutMs: 5000 }),
  );
  await assert.rejects(
    hostJson(process.execPath, ["-e", "process.stdout.write('{bad')"], {
      timeoutMs: 5000,
    }),
  );
});

test("native host JSON bounds output and terminates a stalled command", async () => {
  await assert.rejects(
    hostJson(
      process.execPath,
      ["-e", `process.stdout.write("x".repeat(2 * 1024 * 1024));`],
      { timeoutMs: 5000 },
    ),
    /exceeds size bound/,
  );
  await assert.rejects(
    hostJson(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
      timeoutMs: 100,
    }),
    /failed/,
  );
});

test("native host JSON preserves the original 1 MiB response bound", async () => {
  await assert.rejects(
    hostJson(
      process.execPath,
      [
        "-e",
        'process.stdout.write(JSON.stringify({data:"x".repeat(1024*1024)}));process.exit(0)',
      ],
      { timeoutMs: 5000 },
    ),
    /bound|large|size/i,
  );
});

test("native host JSON preserves the original 1 MiB stderr bound", async () => {
  await assert.rejects(
    hostJson(
      process.execPath,
      [
        "-e",
        'process.stderr.write("x".repeat(1024*1024+1),()=>process.stdout.write("{}"))',
      ],
      { timeoutMs: 5000 },
    ),
    /failed/i,
  );
});

test("native host JSON parse errors never quote response payloads", async () => {
  await assert.rejects(
    hostJson(
      process.execPath,
      [
        "-e",
        'process.stdout.write("private synthetic response");process.exit(0)',
      ],
      { timeoutMs: 5000 },
    ),
    (error) => !/private|synthetic/.test(error.message),
  );
});

test("native host JSON cannot enlarge or disable the 60 second deadline", async () => {
  for (const timeoutMs of [0, 60001, NaN, Infinity])
    await assert.rejects(
      hostJson(process.execPath, ["-e", 'process.stdout.write("{}")'], {
        timeoutMs,
      }),
    );
});
