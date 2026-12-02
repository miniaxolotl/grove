import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { URL } from "node:url";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { zipSync } from "fflate";

const sourceSha = "a".repeat(40);
const version = "1.2.3";
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function helper() {
  const path = new URL("./assets.mjs", import.meta.url);
  assert.ok(existsSync(path), "release downloads need a verified asset helper");
  return import(path);
}
function fixture(versions = {}) {
  const reports = [];
  const files = {};
  for (const target of ["chrome", "firefox", "edge"]) {
    const contents = {
      "manifest.json": Buffer.from(
        JSON.stringify({ version: versions[target] ?? version }),
      ),
    };
    const zip = zipSync(contents, { mtime: new Date(2000, 0, 1) });
    files[`grove-${target}.zip`] = zip;
    reports.push({
      target,
      sourceVersion: versions[target] ?? version,
      sha256: digest(zip),
      files: { "manifest.json": digest(contents["manifest.json"]) },
    });
  }
  files["packages.build.json"] = Buffer.from(JSON.stringify(reports));
  return { version, sourceSha, files };
}

test("release downloads include installable browser ZIPs and a deterministic integrity index", async () => {
  const { prepareAssets, downloadsSection } = await helper();
  const input = fixture();
  const assets = await prepareAssets(input);
  assert.deepEqual(
    assets.map((a) => a.name),
    [
      "grove-chrome.zip",
      "grove-edge.zip",
      "grove-firefox.zip",
      "packages.build.json",
      "downloads.json",
      "SHA256SUMS",
    ],
  );
  assert.deepEqual(assets, await prepareAssets(input));
  const index = JSON.parse(
    Buffer.from(assets.find((a) => a.name === "downloads.json").bytes),
  );
  assert.equal(index.sourceSha, sourceSha);
  assert.equal(index.version, version);
  for (const entry of index.assets) {
    const asset = assets.find((a) => a.name === entry.name);
    assert.equal(entry.sha256, digest(asset.bytes));
  }
  const section = downloadsSection({ version, assets });
  for (const label of ["Chrome", "Edge", "Firefox"])
    assert.ok(section.includes(label), label);
  assert.ok(
    section.includes(
      "https://github.com/miniaxolotl/grove/releases/download/v1.2.3/grove-chrome.zip",
    ),
  );
  assert.match(section, /unsigned/i);
  assert.doesNotMatch(
    section,
    /\.tgz|CLI & MCP|Server|OpenCode|Claude Code|Codex/,
  );
});

test("coordinated publication cannot write independently versioned downloads without their release admission", async () => {
  const mod = await helper();
  assert.equal(typeof mod.assertCoordinatedBrowserSource, "function");
  assert.doesNotThrow(() => mod.assertCoordinatedBrowserSource({}, {}));
  const pinned = {
    browserVersions: { chrome: "2.0.0", edge: "1.1.0", firefox: "1.0.1" },
  };
  assert.throws(
    () => mod.assertCoordinatedBrowserSource({}, pinned),
    /independent/i,
  );
  assert.throws(
    () => mod.assertCoordinatedBrowserSource(pinned, {}),
    /independent/i,
  );
});

test("the product tag can carry independently versioned browser downloads", async () => {
  const { prepareAssets } = await helper();
  const browserVersions = { chrome: "1.5.4", firefox: "2.0.1", edge: "1.5.2" };
  const input = { ...fixture(browserVersions), browserVersions };
  const index = JSON.parse(
    (await prepareAssets(input)).find((a) => a.name === "downloads.json").bytes,
  );
  assert.equal(index.tag, "v" + version);
  assert.deepEqual(index.browserVersions, browserVersions);
  await assert.rejects(
    () =>
      prepareAssets({
        ...input,
        browserVersions: { ...browserVersions, firefox: "2.0.2" },
      }),
    /version/i,
  );
  await assert.rejects(() =>
    prepareAssets({ ...input, browserVersions: { chrome: "1.5.4" } }),
  );
});

test("asset preparation rejects wrong versions, tampered browser files and incomplete manifests", async () => {
  const { prepareAssets } = await helper();
  const wrong = fixture();
  const reports = JSON.parse(wrong.files["packages.build.json"]);
  reports[0].sourceVersion = "9.9.9";
  wrong.files["packages.build.json"] = Buffer.from(JSON.stringify(reports));
  await assert.rejects(() => prepareAssets(wrong), /version/i);
  const zip = fixture();
  zip.files["grove-chrome.zip"] = Buffer.from("changed");
  await assert.rejects(() => prepareAssets(zip), /integrity|digest|hash/i);
  const absent = fixture();
  delete absent.files["grove-edge.zip"];
  await assert.rejects(() => prepareAssets(absent), /missing|incomplete/i);
  await assert.rejects(
    () => prepareAssets({ ...fixture(), sourceSha: "moving-head" }),
    /source/i,
  );
});

test("release uploads reuse identical assets, refuse conflicts before writes and preserve current user notes", async () => {
  const { publishAssets } = await helper();
  const assets = [
    { name: "grove-chrome.zip", bytes: Buffer.from("zip"), label: "Chrome" },
  ];
  const calls = [];
  let body = "Owner notes\n";
  let existing = [
    { name: assets[0].name, digest: `sha256:${digest(assets[0].bytes)}` },
  ];
  const api = {
    version,
    assets,
    assertCurrent: async () => calls.push("guard"),
    readRelease: async () => ({ body, assets: existing }),
    upload: async () => calls.push("upload"),
    updateBody: async (next) => {
      calls.push("body");
      body = next;
    },
  };
  await publishAssets(api);
  assert.equal(calls.includes("upload"), false);
  assert.ok(body.startsWith("Owner notes\n"));
  body += "\nA later owner edit.";
  await publishAssets(api);
  assert.ok(body.endsWith("A later owner edit."));
  assert.equal((body.match(/## Downloads/g) || []).length, 1);
  existing = [{ name: assets[0].name, digest: "sha256:" + "0".repeat(64) }];
  calls.length = 0;
  await assert.rejects(
    () => publishAssets(api),
    /existing|conflict|different/i,
  );
  assert.equal(
    calls.some((c) => ["upload", "body"].includes(c)),
    false,
  );
});

test("download preflight validates every existing byte and owned notes without uploading", async () => {
  const { preflightAssets, prepareAssets } = await helper();
  assert.equal(typeof preflightAssets, "function");
  const assets = await prepareAssets(fixture());
  let existing = assets.map((a) => ({
    name: a.name,
    digest: `sha256:${digest(a.bytes)}`,
  }));
  let body = "Owner notes",
    guards = 0,
    reads = 0,
    downloads = 0;
  const api = {
    version,
    assets,
    assertCurrent: async () => {
      guards++;
    },
    readRelease: async () => {
      reads++;
      return { body, assets: existing };
    },
    downloadExisting: async (a) => {
      downloads++;
      return assets.find((v) => v.name === a.name).bytes;
    },
    upload: () => assert.fail("preflight wrote"),
    updateBody: () => assert.fail("preflight edited notes"),
  };
  await preflightAssets(api);
  assert.equal(guards, 2);
  assert.equal(reads, 1);
  assert.equal(body, "Owner notes");
  existing[0].digest = null;
  await preflightAssets(api);
  assert.equal(downloads, 1);
  existing.at(-1).digest = "sha256:" + "0".repeat(64);
  await assert.rejects(() => preflightAssets(api), /different bytes/);
  existing = [];
  await preflightAssets(api); // Missing assets are pending, not a reason to upload.
  body = "<!-- grove-downloads:start -->broken";
  await assert.rejects(() => preflightAssets(api), /markers/);
  await assert.rejects(
    () =>
      preflightAssets({
        ...api,
        assertCurrent: () => {
          throw Error("superseded");
        },
      }),
    /superseded/,
  );
});

test("download preflight rejects supersession during release reads or byte downloads", async () => {
  const { preflightAssets, prepareAssets } = await helper();
  const assets = await prepareAssets(fixture());
  for (const during of ["release", "download"]) {
    let current = true;
    await assert.rejects(
      () =>
        preflightAssets({
          version,
          assets,
          assertCurrent: () => assert(current, "superseded"),
          readRelease: async () => {
            if (during === "release") current = false;
            return { body: "Owner notes", assets: [{ name: assets[0].name }] };
          },
          downloadExisting: async () => {
            current = false;
            return assets[0].bytes;
          },
        }),
      /superseded/,
    );
  }
});

test("uncertain uploads reconcile actual bytes before another mutation and malformed owned notes fail closed", async () => {
  const { publishAssets } = await helper();
  const asset = {
    name: "grove-chrome.zip",
    bytes: Buffer.from("zip"),
    label: "Chrome",
  };
  let existing = [];
  let uploads = 0;
  let body = "Release notes";
  const api = {
    version,
    assets: [asset],
    assertCurrent: async () => {},
    readRelease: async () => ({ body, assets: existing }),
    upload: async () => {
      uploads++;
      existing = [
        { name: asset.name, digest: `sha256:${digest(asset.bytes)}` },
      ];
      throw new Error("connection lost after acceptance");
    },
    updateBody: async (next) => {
      body = next;
    },
  };
  await publishAssets(api);
  assert.equal(uploads, 1);
  assert.match(body, /## Downloads/);
  body = "Owner notes\n<!-- grove-downloads:start -->broken";
  await assert.rejects(() => publishAssets(api), /marker|section/i);
  assert.equal(uploads, 1);
  existing = [{ name: asset.name, digest: null }];
  body = "Owner notes";
  await publishAssets({ ...api, downloadExisting: async () => asset.bytes });
  assert.equal(uploads, 1);
});

test("production attaches release downloads after coordinated publication with job-scoped write access", async () => {
  const workflow = await readFile(
    new URL("../../.github/workflows/deploy.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /publish:[\s\S]*?permissions:\s+contents: write/);
  assert.ok(
    workflow.indexOf("run: node scripts/release/assets.mjs\n") >
      workflow.indexOf("node scripts/publish.mjs\n"),
  );
  assert.match(workflow, /node scripts\/release\/assets.mjs/);
});

test("unconfirmed uploads and superseded operations stop without repeated writes", async () => {
  const { publishAssets } = await helper();
  const assets = ["chrome", "edge"].map((browser) => ({
    name: `grove-${browser}.zip`,
    bytes: Buffer.from(browser),
  }));
  let uploads = 0;
  let writes = 0;
  const api = {
    version,
    assets,
    assertCurrent: async () => {},
    readRelease: async () => ({ body: "notes", assets: [] }),
    upload: async () => {
      uploads++;
      throw new Error("not confirmed");
    },
    updateBody: async () => {
      writes++;
    },
  };
  await assert.rejects(() => publishAssets(api), /not confirmed/);
  assert.equal(uploads, 1);
  assert.equal(writes, 0);
  uploads = 0;
  await assert.rejects(
    () =>
      publishAssets({
        ...api,
        assertCurrent: async () => {
          throw new Error("superseded");
        },
      }),
    /superseded/,
  );
  assert.equal(uploads, 0);
});

test("an asset inventory read cannot carry stale production authority into an upload", async () => {
  const { publishAssets } = await helper();
  const asset = { name: "grove-chrome.zip", bytes: Buffer.from("zip") };
  let current = true,
    reads = 0,
    uploads = 0;
  const existing = [];
  await assert.rejects(
    publishAssets({
      version,
      assets: [asset],
      assertCurrent: () => assert(current, "superseded"),
      readRelease: async () => {
        if (++reads === 2) current = false;
        return { body: "Owner notes", assets: existing };
      },
      upload: async () => {
        uploads++;
        existing.push({
          name: asset.name,
          digest: `sha256:${digest(asset.bytes)}`,
        });
      },
      updateBody: () => assert.fail("superseded notes write"),
    }),
    /superseded/,
  );
  assert.equal(
    uploads,
    0,
    "the last remote read must precede the mutation fence",
  );
});

for (const during of ["inventory", "download", "final notes read"])
  test(`publication replay rejects supersession during its ${during}`, async () => {
    const { publishAssets, downloadsSection } = await helper();
    const asset = { name: "grove-chrome.zip", bytes: Buffer.from("zip") };
    const body = `Owner notes\n\n${downloadsSection({ version, assets: [asset] })}\n`;
    let current = true,
      reads = 0,
      downloads = 0;
    await assert.rejects(
      publishAssets({
        version,
        assets: [asset],
        assertCurrent: () => assert(current, "superseded"),
        readRelease: async () => {
          reads++;
          if (
            (during === "inventory" && reads === 2) ||
            (during === "final notes read" && reads === 3)
          )
            current = false;
          return {
            body,
            assets: [
              {
                name: asset.name,
                digest:
                  during === "download"
                    ? null
                    : `sha256:${digest(asset.bytes)}`,
              },
            ],
          };
        },
        downloadExisting: async () => {
          if (++downloads === 2) current = false;
          return asset.bytes;
        },
        upload: () => assert.fail("replay must not upload"),
        updateBody: () => assert.fail("replay must not edit notes"),
      }),
      /superseded/,
    );
  });

test("publication rejects supersession during confirmation of an accepted notes write", async () => {
  const { publishAssets } = await helper();
  const asset = { name: "grove-chrome.zip", bytes: Buffer.from("zip") };
  let body = "Owner notes",
    current = true,
    edits = 0;
  await assert.rejects(
    publishAssets({
      version,
      assets: [asset],
      assertCurrent: () => assert(current, "superseded"),
      readRelease: async () => {
        if (edits) current = false;
        return {
          body,
          assets: [
            { name: asset.name, digest: `sha256:${digest(asset.bytes)}` },
          ],
        };
      },
      upload: () => assert.fail("verified asset must not upload"),
      updateBody: async (next) => {
        edits++;
        body = next;
        throw new Error("accepted before disconnect");
      },
    }),
    /superseded/,
  );
  assert.equal(edits, 1, "accepted writes must not be blindly repeated");
});

test("a confirmed notes write is reconciled after transport failure and existing user assets remain untouched", async () => {
  const { publishAssets } = await helper();
  const asset = { name: "grove-chrome.zip", bytes: Buffer.from("zip") };
  let body = "Owner's original release notes";
  let edits = 0;
  const existing = [
    { name: asset.name, digest: `sha256:${digest(asset.bytes)}` },
    { name: "owner-document.pdf", digest: null },
  ];
  await publishAssets({
    version,
    assets: [asset],
    assertCurrent: async () => {},
    readRelease: async () => ({ body, assets: existing }),
    upload: async () =>
      assert.fail("existing verified ZIP must not be uploaded again"),
    updateBody: async (next) => {
      edits++;
      body = next;
      throw new Error("accepted before disconnect");
    },
  });
  assert.equal(edits, 1);
  assert.ok(body.startsWith("Owner's original release notes"));
  assert.equal(existing[1].name, "owner-document.pdf");
});
