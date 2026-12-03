import { readGitHubJson } from "./github-json.mjs";
import { pathToFileURL } from "node:url";
import process from "node:process";
import console from "node:console";

const branches = {
  "bramble-labs/website": ["production"],
  "bramble-labs/fern": ["staging", "production"],
  "miniaxolotl/burrow": ["production"],
  "miniaxolotl/grove": ["production"],
};
function assertRef(context, read, admittedBranches) {
  const branch = context.ref?.replace(/^refs\/heads\//, "");
  if (
    context.protected !== "true" ||
    !context.ref?.startsWith("refs/heads/") ||
    !admittedBranches[context.repository]?.includes(branch) ||
    !/^[a-f0-9]{40}$/.test(context.sha ?? "")
  )
    throw new Error("A protected admitted release context is required");
  const current = read(`repos/${context.repository}/git/ref/heads/${branch}`);
  if (current?.object?.sha !== context.sha)
    throw new Error(
      "Release operation was superseded or its identity is unavailable",
    );
  return context.sha;
}
export function assertCurrentRef(context, read = readGitHubJson) {
  return assertRef(context, read, branches);
}
export function assertSourceReleaseRef(context, read = readGitHubJson) {
  if (
    context.actions !== "true" ||
    context.workflowRef !==
      "miniaxolotl/grove/.github/workflows/release.yml@refs/heads/development"
  )
    throw new Error("A protected Source Release context is required");
  return assertRef(context, read, { "miniaxolotl/grove": ["development"] });
}
export function workflowContext() {
  return {
    repository: process.env.GITHUB_REPOSITORY,
    ref: process.env.GITHUB_REF,
    sha: process.env.GITHUB_SHA,
    protected: process.env.GITHUB_REF_PROTECTED,
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const [mode, ...extra] = process.argv.slice(2);
    if (extra.length || (mode !== undefined && mode !== "source-release"))
      throw new Error("Unsupported release fence mode");
    if (mode === "source-release")
      assertSourceReleaseRef({
        ...workflowContext(),
        actions: process.env.GITHUB_ACTIONS,
        workflowRef: process.env.GITHUB_WORKFLOW_REF,
      });
    else assertCurrentRef(workflowContext());
  } catch {
    console.error("Release mutation fence failed; no write is authorised");
    process.exitCode = 1;
  }
}
