import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, open, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Some native CLIs exit before a large pipe write drains. A regular stdout file
// preserves their complete response without retrying or bypassing CLI auth.
export async function hostJson(
  binary,
  args,
  { cwd, env, timeoutMs = 60_000 } = {},
) {
  assert(
    Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60_000,
  );
  const directory = await mkdtemp(join(tmpdir(), "grove-host-json-"));
  const path = join(directory, "response.json");
  let output;
  try {
    output = await open(path, "wx", 0o600);
    await new Promise((resolve, reject) => {
      const child = spawn(binary, args, {
        cwd,
        env,
        stdio: ["ignore", output.fd, "pipe"],
        timeout: timeoutMs,
        killSignal: "SIGKILL",
      });
      let stderrBytes = 0;
      child.stderr.on("data", (chunk) => {
        stderrBytes += chunk.length;
        if (stderrBytes > 1024 * 1024) child.kill("SIGKILL");
      });
      child.once("error", () =>
        reject(new Error("Native host command failed")),
      );
      child.once("close", (code) => {
        if (code !== 0 || stderrBytes > 1024 * 1024)
          reject(new Error("Native host command failed"));
        else resolve();
      });
    });
    assert(
      (await output.stat()).size <= 1024 * 1024,
      "Native JSON response exceeds size bound",
    );
    const text = await readFile(path, "utf8");
    try {
      return JSON.parse(text);
    } catch {
      throw new Error("Invalid native host JSON response");
    }
  } finally {
    await output?.close();
    await rm(directory, { recursive: true, force: true });
  }
}
