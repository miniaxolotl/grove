import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import manifest from "../../lib/shared/data/writing/manifest.json" with { type: "json" };
import * as assets from "../../lib/shared/src/writing-assets.ts";

test("Harper rejects stale or truncated runtime bytes before instantiation", async () => {
  const binary = await readFile(
    new URL(
      "../../lib/shared/node_modules/harper.js/dist/harper_wasm_slim_bg.wasm",
      import.meta.url,
    ),
  );
  assert.equal(typeof assets.verifyHarperResponse, "function");
  const response = await assets.verifyHarperResponse(new Response(binary));
  assert.equal(response.headers.get("Content-Type"), "application/wasm");
  assert.deepEqual(
    new Uint8Array(await response.arrayBuffer()),
    new Uint8Array(binary),
  );
  await assert.rejects(
    assets.verifyHarperResponse(new Response(binary.subarray(1))),
    /unavailable/i,
  );
  const stale = Buffer.from(binary);
  stale[stale.length - 1] ^= 1;
  await assert.rejects(
    assets.verifyHarperResponse(new Response(stale)),
    /unavailable/i,
  );
});

const root = new URL("../../lib/shared/data/writing/", import.meta.url);

test("native worker bundles exclude Hunspell's unused wrapper and its ID dependency", async () => {
  const workspace = fileURLToPath(new URL("../../", import.meta.url));
  const bundle = await build({
    entryPoints: [workspace + "lib/shared/src/writing-harper-worker.ts"],
    bundle: true,
    platform: "browser",
    format: "esm",
    conditions: ["worker"],
    define: { process: "undefined" },
    write: false,
    metafile: true,
  });
  const inputs = Object.keys(bundle.metafile!.inputs);
  assert.ok(inputs.some((input) => input.endsWith("lib/browser/hunspell.js")));
  assert.ok(
    inputs.every(
      (input) =>
        !/hunspellLoader|emscripten-wasm-loader|\/nanoid(?:\/|@)/.test(input),
    ),
  );
  const { stdout } = await promisify(execFile)(
    "pnpm",
    ["--filter", "@lib/shared", "list", "--prod", "--depth", "1", "--json"],
    { cwd: workspace, timeout: 30000 },
  );
  const [shared] = JSON.parse(stdout);
  assert.equal(shared.name, "@lib/shared");
  const engine = shared.dependencies["hunspell-asm"];
  assert.ok(engine, "native runtime must remain installed");
  assert.equal(
    engine.dependencies?.nanoid,
    undefined,
    "the unused wrapper ID dependency must not enter the production graph",
  );
  assert.equal(
    engine.dependencies?.["emscripten-wasm-loader"],
    undefined,
    "the unused loader must not retain an indirect vulnerable ID dependency",
  );
});

test("all licensed source and notice assets are pinned and present", async () => {
  for (const entry of manifest.files) {
    assert.match(entry.file, /^(?:[\w.-]+\/)*[\w.-]+$/);
    const data = await readFile(new URL(entry.file, root));
    assert.equal(data.length, entry.bytes);
    assert.equal(createHash("sha256").update(data).digest("hex"), entry.sha256);
  }
  assert.equal(manifest.engineSources.length, 3);
  const revision = createHash("sha256")
    .update(
      manifest.engine +
        "\n" +
        [...manifest.files, ...manifest.binaries]
          .map((entry) => `${entry.file}:${entry.sha256}`)
          .join("\n"),
    )
    .digest("hex");
  assert.equal(manifest.revision, revision);
  for (const entry of manifest.binaries) {
    const bytes = await readFile(
      new URL(`../../${entry.file}`, import.meta.url),
    );
    assert.equal(bytes.length, entry.bytes);
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      entry.sha256,
    );
  }
  assert.ok(
    manifest.files.some(
      (entry) => entry.file === "licenses/hunspell-COPYING.LESSER.txt",
    ),
  );
});

test("dictionary loads stay same-origin, reject tampering and bound decompression", async () => {
  const module = await import("../../lib/shared/src/writing-assets.ts").catch(
    () => ({}),
  );
  assert.ok(
    "loadSpellingDictionary" in module,
    "a bounded verified dictionary loader is required",
  );
  const requested: string[] = [];
  const asset = manifest.dictionaries.fr.aff.file;
  const compressed = await readFile(new URL(asset, root));
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    requested.push(url.href);
    return new Response(
      await readFile(new URL(url.pathname.split("/").at(-1)!, root)),
    );
  };
  const dictionary = await module.loadSpellingDictionary(
    "fr",
    new URL("https://grovenote.app/proofing/worker.js"),
    fetcher,
  );
  assert.ok(dictionary.aff.byteLength > 0 && dictionary.dic.byteLength > 0);
  assert.equal(requested.length, 2);
  for (const url of requested)
    assert.match(
      url,
      /^https:\/\/grovenote\.app\/proofing\/dictionaries\/[a-f0-9]+\/[\w.-]+\.gz$/,
    );
  await assert.rejects(
    module.loadSpellingDictionary(
      "fr",
      new URL("https://grovenote.app/proofing/worker.js"),
      async () => new Response("corrupted"),
    ),
    /unavailable/i,
  );
  await assert.rejects(
    module.loadSpellingDictionary(
      "fr",
      new URL("https://grovenote.app/proofing/worker.js"),
      async () => {
        const response = new Response(compressed);
        Object.defineProperty(response, "url", {
          value: "https://untrusted.test/redirect",
        });
        return response;
      },
    ),
    /unavailable/i,
  );
  await assert.rejects(
    module.loadSpellingDictionary(
      "fr",
      new URL("https://grovenote.app/proofing/worker.js"),
      async () => new Response(new Uint8Array(7 * 1024 * 1024)),
    ),
    /unavailable/i,
  );
});

test("owned terminal asset streams need no closed-reader release and still cancel oversized input", async (t) => {
  // Some WebKit worker builds synchronously hang in releaseLock after EOF.
  // The loader owns these streams; neither completed nor cancelled readers
  // need to be handed back for another consumer.
  const release = t.mock.method(
    ReadableStreamDefaultReader.prototype,
    "releaseLock",
    () => {
      throw new Error("Synthetic closed-reader release failure");
    },
  );
  const dictionary = await assets.loadSpellingDictionary(
    "fr",
    new URL("https://grovenote.app/proofing/worker.js"),
    async (input) =>
      new Response(
        await readFile(
          new URL(new URL(String(input)).pathname.split("/").at(-1)!, root),
        ),
      ),
  );
  assert.equal(dictionary.aff.byteLength, manifest.dictionaries.fr.aff.bytes);
  assert.equal(dictionary.dic.byteLength, manifest.dictionaries.fr.dic.bytes);
  let cancelled = false;
  await assert.rejects(
    assets.loadSpellingDictionary(
      "fr",
      new URL("https://grovenote.app/proofing/worker.js"),
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new Uint8Array(7 * 1024 * 1024));
            },
            cancel() {
              cancelled = true;
            },
          }),
        ),
    ),
    /unavailable/i,
  );
  assert.equal(cancelled, true);
  assert.equal(release.mock.callCount(), 0);
});

test("the packaged offline loader admits only exact pinned dictionary paths", async () => {
  const { fetch: packagedFetch } =
    await import("../../packages/browser-extension/src/writing/worker-asset.ts");
  Reflect.set(globalThis, "location", {
    href: "moz-extension://fixture/harper-worker.js",
  });
  const originalXHR = Reflect.get(globalThis, "XMLHttpRequest");
  const seen: string[] = [];
  Reflect.set(
    globalThis,
    "XMLHttpRequest",
    class {
      response = new Uint8Array([1]).buffer;
      onload = () => {};
      open(_method: string, url: string) {
        seen.push(url);
      }
      send() {
        this.onload();
      }
      abort() {}
    },
  );
  try {
    const prefix = `moz-extension://fixture/dictionaries/${manifest.revision}/`;
    await packagedFetch(prefix + manifest.dictionaries.fr.aff.file);
    assert.deepEqual(seen, [prefix + manifest.dictionaries.fr.aff.file]);
    for (const path of [
      "https://untrusted.test/fr.aff.gz",
      prefix + "../fr.aff.gz",
      prefix + "fr.aff.gz?draft=private",
    ])
      await assert.rejects(packagedFetch(path));
  } finally {
    Reflect.set(globalThis, "XMLHttpRequest", originalXHR);
  }
});
