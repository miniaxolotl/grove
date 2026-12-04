import assert from "node:assert/strict";
import { runProcess } from "../../ops/held-operator/operator-io.mjs";

// Share bounded Linux tree supervision. Anonymous sealed regular stdout keeps
// immediate-exit native CLI writes intact without unbounded temporary files.
export async function hostJson(
  binary,
  args,
  { cwd, env, timeoutMs = 60_000 } = {},
) {
  assert(
    Number.isSafeInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 60_000,
  );
  let output;
  try {
    output = await runProcess(binary, args, undefined, {
      cwd,
      env,
      timeoutMs,
      maxBytes: 1024 * 1024,
      maxStderrBytes: 1024 * 1024,
      sealedStdout: true,
    });
  } catch (error) {
    // Discard command details as well as stderr; only the bounded public code escapes.
    // eslint-disable-next-line preserve-caught-error
    throw new Error(
      error.code === "SUBPROCESS_OUTPUT_LIMIT"
        ? "Native JSON response exceeds size bound"
        : "Native host command failed",
    );
  }
  try {
    return JSON.parse(output.toString("utf8"));
  } catch {
    throw new Error("Invalid native host JSON response");
  }
}
