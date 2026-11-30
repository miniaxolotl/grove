import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { existsSync, readFileSync } from "node:fs";
import { URL } from "node:url";
import { Manifest, setLogger } from "release-please";

setLogger({ info() {}, warn() {}, error() {}, debug() {}, trace() {} });
const file = (path) => new URL(`../../../${path}`, import.meta.url);
const read = (path) => readFileSync(file(path), "utf8");
async function* iterate(values) {
  yield* values;
}

/** Simulate the real upstream strategy, with distinct bootstrap/tagged histories. */
export async function upstreamVersioning({
  version,
  message,
  path = "package.json",
  bootstrap = false,
}) {
  const config = JSON.parse(read("release-please-config.json"));
  const extra = config.packages["."]["extra-files"].map((entry) =>
    typeof entry === "string" ? entry : entry.path,
  );
  const paths = ["package.json", ...extra];
  const sources = bootstrap
    ? paths
    : [...paths, "package-lock.json", "CHANGELOG.md"];
  const files = Object.fromEntries(
    sources
      .filter((name) => existsSync(file(name)))
      .map((name) => [name, read(name)]),
  );
  if (!bootstrap)
    files["package.json"] = JSON.stringify({
      ...JSON.parse(files["package.json"]),
      version,
    });
  files["release-please-config.json"] = JSON.stringify(config);
  files[".release-please-manifest.json"] = JSON.stringify({ ".": version });
  const base = bootstrap ? config["bootstrap-sha"] : "b".repeat(40);
  const github = {
    repository: {
      owner: bootstrap ? "miniaxolotl" : "fixture",
      repo: bootstrap ? "grove" : "app",
      defaultBranch: "development",
    },
    async getFileContentsOnBranch(name) {
      if (bootstrap)
        assert.ok(name in files, `Unexpected source read: ${name}`);
      if (!(name in files))
        throw Object.assign(new Error("Fixture file absent"), { status: 404 });
      return {
        parsedContent: files[name],
        content: Buffer.from(files[name]).toString("base64"),
        sha: "f".repeat(40),
      };
    },
    async getFileJson(name) {
      return JSON.parse(files[name]);
    },
    releaseIterator: () =>
      iterate(
        bootstrap
          ? []
          : [{ tagName: `v${version}`, sha: base, notes: "previous" }],
      ),
    tagIterator: () =>
      iterate(bootstrap ? [] : [{ name: `v${version}`, sha: base }]),
    mergeCommitIterator: () =>
      iterate([
        { sha: "a".repeat(40), message, files: [path] },
        {
          sha: base,
          message: bootstrap ? "feat: historical release" : "chore: previous",
          files: [path],
        },
      ]),
    pullRequestIterator: () => iterate([]),
  };
  const manifest = await Manifest.fromManifest(github, "development");
  const proposals = await manifest.buildPullRequests();
  for (const update of proposals[0]?.updates ?? [])
    if (update.path in files || update.createIfMissing)
      files[update.path] = update.updater.updateContent(files[update.path]);
  return { files, paths, extra, proposals };
}
