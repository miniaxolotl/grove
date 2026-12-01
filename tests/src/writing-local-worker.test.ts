import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { writingSettingsSchema } from "../../lib/shared/src/writing-settings.ts";
import { createHarperClient } from "../../lib/shared/src/writing-client.ts";
import { writingAssetRevision } from "../../lib/shared/src/writing-assets.ts";

test("worker coalesces regional checks", { timeout: 20000 }, async () => {
  const server = createServer(async (request, response) => {
    try {
      const file = request.url!.split("/").at(-1)!;
      assert.match(file, /^[\w.-]+\.gz$/);
      const bytes = await readFile(
        new URL(`../../lib/shared/data/writing/${file}`, import.meta.url),
      );
      response.writeHead(200).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  let receive: (event: MessageEvent) => void = () => {};
  const replies: Record<string, unknown>[] = [];
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const scope = {
    location: { href: `http://127.0.0.1:${address.port}/proofing/worker.js` },
    addEventListener(_type: string, handler: typeof receive) {
      receive = handler;
    },
    postMessage(reply: Record<string, unknown>) {
      replies.push(reply);
      if (replies.length === 3) finish();
    },
  };
  // The production entry also installs itself in its dedicated worker global.
  Reflect.set(globalThis, "self", {
    location: scope.location,
    addEventListener() {},
  });
  const { runHarperWorker } =
    await import("../../lib/shared/src/writing-harper-worker.ts");
  runHarperWorker(scope as unknown as DedicatedWorkerGlobalScope);
  const settings = writingSettingsSchema.parse({});
  try {
    for (const [id, locale, text] of [
      [1, "fr-CA", "L’ordinnateur."],
      [2, "de-DE", "Fehller"],
      [3, "de-CH", "Die Straße."],
    ] as const)
      receive({
        data: {
          type: "check",
          id,
          locale,
          text,
          settings,
          assets: writingAssetRevision,
        },
      } as MessageEvent);
    await done;
    const first = replies.find((reply) => reply.id === 1)!;
    assert.equal((first.result as { language?: string })?.language, "fr");
    assert.equal(first.assets, writingAssetRevision);
    assert.equal(replies.find((reply) => reply.id === 2)?.superseded, true);
    const last = replies.find((reply) => reply.id === 3)!;
    assert.equal((last.result as { language?: string })?.language, "de");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("the client rejects stale asset replies instead of reporting a different regional engine", async () => {
  let listener: (event: MessageEvent) => void = () => {};
  const sent: Record<string, unknown>[] = [];
  const client = createHarperClient({
    addEventListener(type: string, handler: unknown) {
      if (type === "message") listener = handler as typeof listener;
    },
    removeEventListener() {},
    terminate() {},
    postMessage(message: Record<string, unknown>) {
      sent.push(message);
    },
  } as unknown as Worker);
  try {
    const result = client.check(
      "Die Straße.",
      writingSettingsSchema.parse({ locale: "de-CH" }),
    );
    void result.catch(() => undefined);
    assert.equal(sent[0].locale, "de-CH");
    assert.equal(sent[0].assets, writingAssetRevision);
    listener({
      data: {
        id: sent[0].id,
        result: { language: "en", issues: [], checkedTo: 11, complete: true },
      },
    } as MessageEvent);
    await assert.rejects(result, /unavailable/i);
  } finally {
    client.dispose();
  }
});

test("rapid client changes retain only one active and one latest queued request", async () => {
  let listener: (event: MessageEvent) => void = () => {};
  const sent: Record<string, unknown>[] = [];
  const client = createHarperClient({
    addEventListener(type: string, handler: unknown) {
      if (type === "message") listener = handler as typeof listener;
    },
    removeEventListener() {},
    terminate() {},
    postMessage(message: Record<string, unknown>) {
      sent.push(message);
    },
  } as unknown as Worker);
  try {
    const outcomes = Array.from({ length: 30 }, (_, index) =>
      client
        .check(String(index), writingSettingsSchema.parse({}), "fr-CA")
        .then(
          () => "done",
          (error: Error) => error.constructor.name,
        ),
    );
    assert.equal(sent.length, 1);
    listener({
      data: {
        id: sent[0].id,
        assets: writingAssetRevision,
        result: { language: "fr", issues: [], checkedTo: 1, complete: true },
      },
    } as MessageEvent);
    assert.equal(sent.length, 2);
    assert.equal(sent[1].text, "29");
    listener({
      data: {
        id: sent[1].id,
        assets: writingAssetRevision,
        result: { language: "fr", issues: [], checkedTo: 2, complete: true },
      },
    } as MessageEvent);
    const results = await Promise.all(outcomes);
    assert.equal(results.filter((result) => result === "done").length, 2);
    assert.equal(
      results.filter((result) => result === "WritingCheckSuperseded").length,
      28,
    );
  } finally {
    client.dispose();
  }
});
