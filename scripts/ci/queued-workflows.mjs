import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

// actionlint 1.7.12 predates GitHub's native pending-run queue. Validate only
// these complete, literal workflow-level blocks ourselves. Blank just the
// validated extension line, preserving all other input and diagnostic positions.
// Unsupported values, duplicates, aliases and cancellation combinations go to
// actionlint unchanged: they fail, never enter a broad ignore filter.
export function lintInput(source) {
  return source.replace(
    /^concurrency:\n {2}group: (production-release|release-please-development)\n {2}cancel-in-progress: false\n {2}queue: max\n(?=\S)/gm,
    (_, group) =>
      `concurrency:\n  group: ${group}\n  cancel-in-progress: false\n\n`,
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [binary, ...options] = process.argv.slice(2);
  let status = 0;
  for (const name of readdirSync(".github/workflows").sort()) {
    if (!/\.ya?ml$/.test(name)) continue;
    const file = `.github/workflows/${name}`;
    const result = spawnSync(
      binary,
      [...options, "-stdin-filename", file, "-"],
      {
        input: lintInput(readFileSync(file, "utf8")),
        encoding: "utf8",
        stdio: ["pipe", "inherit", "inherit"],
      },
    );
    if (result.error || result.signal)
      throw new Error("Workflow lint process failed");
    if (result.status !== 0) status = result.status;
  }
  process.exitCode = status;
}
