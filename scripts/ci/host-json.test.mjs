import assert from "node:assert/strict";
import process from "node:process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { test } from "node:test";
import { hostJson } from "../testing/host-json.mjs";

function killFixture(pid) {
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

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
    // A sealed file can reject an oversized write before any bytes are written;
    // immediate-exit CLIs may swallow that write error, leaving invalid/empty JSON.
    /exceeds size bound|Invalid native host JSON|Native host command failed/,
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
        'require("node:fs").writeSync(1,JSON.stringify({data:"x".repeat(1024*1024-10)}));process.exit(0)',
      ],
      { timeoutMs: 5000 },
    ),
    /bound|large|size/i,
  );
});

test("native host JSON accepts exactly 1 MiB and does not trim NUL bytes", async () => {
  const result = await hostJson(process.execPath, [
    "-e",
    'require("node:fs").writeSync(1,JSON.stringify({data:"x".repeat(1024*1024-11)}));process.exit(0)',
  ]);
  assert.equal(result.data.length, 1024 * 1024 - 11);
  await assert.rejects(
    hostJson(process.execPath, [
      "-e",
      'require("node:fs").writeSync(1,Buffer.from([123,125,0]));process.exit(0)',
    ]),
    /Invalid native host JSON/,
  );
});

test("native host JSON preserves isolated environment and does not cap unrelated files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "grove-capture-env-"));
  try {
    const result = await hostJson(
      process.execPath,
      [
        "-e",
        `
      const fs=require("node:fs");
      fs.writeFileSync("unrelated",Buffer.alloc(2*1024*1024));
      process.stdout.write(JSON.stringify({cwd:process.cwd(),size:fs.statSync("unrelated").size,
        home:process.env.HOME,path:process.env.PATH,token:process.env.GROVE_API_KEY??null}));
    `,
      ],
      {
        cwd: directory,
        env: { HOME: directory, PATH: "/isolated-empty-path" },
      },
    );
    assert.deepEqual(result, {
      cwd: directory,
      size: 2 * 1024 * 1024,
      home: directory,
      path: "/isolated-empty-path",
      token: null,
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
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

test("native host JSON command failures discard private stderr and nested causes", async () => {
  await assert.rejects(
    hostJson(process.execPath, [
      "-e",
      'require("node:fs").writeSync(2,"private synthetic stderr");process.exit(7)',
    ]),
    (error) =>
      error.message === "Native host command failed" &&
      error.cause === undefined,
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

test("native host JSON bounds stdout storage during execution, not only after exit", async () => {
  const directory = await mkdtemp(join(tmpdir(), "grove-capture-bound-"));
  const measured = join(directory, "size.json");
  try {
    await assert.rejects(
      hostJson(
        process.execPath,
        [
          "-e",
          `
      const fs=require("node:fs");
      try { fs.writeSync(1,Buffer.alloc(2*1024*1024,120)); } catch {}
      fs.writeFileSync(process.argv[1],JSON.stringify(fs.fstatSync(1).size));
    `,
          measured,
        ],
        { timeoutMs: 5000 },
      ),
    );
    assert(
      Number(await readFile(measured, "utf8")) <= 1024 * 1024 + 1,
      "The stdout descriptor must have a kernel-enforced allocation cap",
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("native host JSON reaps inherited-pipe descendants instead of waiting past its deadline", async () => {
  const directory = await mkdtemp(join(tmpdir(), "grove-capture-child-"));
  const pidPath = join(directory, "child.pid");
  try {
    const started = performance.now();
    const result = await hostJson(
      process.execPath,
      [
        "-e",
        `
      const {spawn}=require("node:child_process");
      const child=spawn(process.execPath,["-e",
        'require("node:fs").writeFileSync(process.argv[1],String(process.pid));process.stdout.write("ready");setTimeout(()=>{},3000)',
        process.argv[1]],{stdio:["ignore","pipe",2]});
      child.stdout.once("data",()=>{process.stdout.write("{}");process.exit(0)});
    `,
        pidPath,
      ],
      { timeoutMs: 1000 },
    );
    assert.deepEqual(result, {});
    assert(
      performance.now() - started < 2000,
      "A direct-child exit must not disarm the capture deadline while descendants hold stderr",
    );
    const pid = Number(await readFile(pidPath, "utf8"));
    const state = await readFile(`/proc/${pid}/stat`, "utf8").catch(() => "");
    assert(
      !state || state.slice(state.lastIndexOf(")") + 2).startsWith("Z"),
      "Owned descendants must not outlive successful capture",
    );
  } finally {
    const pid = Number(await readFile(pidPath, "utf8").catch(() => "0"));
    if (pid > 0) {
      const command = await readFile(`/proc/${pid}/cmdline`, "utf8").catch(
        () => "",
      );
      if (command.includes(pidPath)) {
        killFixture(pid);
      }
    }
    await rm(directory, { recursive: true, force: true });
  }
});
