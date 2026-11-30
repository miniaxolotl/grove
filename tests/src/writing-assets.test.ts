import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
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
