import assert from "node:assert/strict";
import { test } from "node:test";
import { writingSettingsSchema } from "../../lib/shared/src/writing-settings.ts";
import * as protocol from "../../packages/browser-extension/src/writing/local-protocol.ts";

test("a stale private host is replaced before receiving any paragraph", async () => {
  const events: string[] = [];
  let current = { id: "old" };
  const result = await protocol.compatibleWritingHost({
    find: async () => current,
    probe: async (host: { id: string }) => {
      events.push(`probe:${host.id}`);
      return host.id === "new";
    },
    close: async () => {
      events.push("close");
    },
    create: async () => {
      events.push("create");
      current = { id: "new" };
    },
  });
  assert.equal(result.id, "new");
  assert.deepEqual(events, ["probe:old", "close", "create", "probe:new"]);
});

test("raw legacy results and another locale cannot impersonate the current host reply", async () => {
  const settings = writingSettingsSchema.parse({ locale: "en-GB" });
  const result = { language: "en", issues: [], complete: true, checkedTo: 5 };
  assert.throws(() => protocol.acceptLocalWritingReply(result, settings));
  const reply = { ...protocol.writingHostIdentity, locale: "en-GB", result };
  assert.equal(protocol.acceptLocalWritingReply(reply, settings), result);
  assert.throws(() =>
    protocol.acceptLocalWritingReply({ ...reply, locale: "en-US" }, settings),
  );
  assert.throws(() =>
    protocol.acceptLocalWritingReply({ ...reply, protocol: -1 }, settings),
  );
  await assert.rejects(
    protocol.compatibleWritingHost({
      find: async () => ({ id: "old" }),
      probe: async () => false,
      create: async () => {},
    }),
  );
});
