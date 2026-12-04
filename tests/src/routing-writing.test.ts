import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createDatabase, tenant } from "@lib/database";
import type { GenerationProvider, InferenceOptions } from "@lib/ai";
import { MemoryService, sessionPrincipal, runTask } from "@lib/memory";
import {
  WritingTools,
  writingHandlers,
} from "../../lib/memory/src/writing-jobs.ts";
import { writingRequestSchema } from "@lib/shared/writing-assistance";
import type { Principal } from "@lib/shared/contracts";

test("routed writing carries the durable request identity and reauthorizes every send after consent changes", async () => {
  const source = process.env.TEST_MIGRATION_DATABASE_URL!;
  assert(new URL(source).pathname.endsWith("_test"));
  const authority = createDatabase(source),
    name = `grove_routing_writing_${randomUUID().replaceAll("-", "")}_test`;
  await authority.raw("CREATE DATABASE ??", [name]);
  const target = (input: string) => {
    const url = new URL(input);
    url.pathname = `/${name}`;
    return url.href;
  };
  const admin = createDatabase(target(source)),
    db = createDatabase(target(process.env.TEST_DATABASE_URL!)),
    worker = createDatabase(target(process.env.TEST_WORKER_DATABASE_URL!));
  try {
    await admin.migrate.latest();
    const subject = `routing_writing_${randomUUID()}`;
    const accountId = (
      await db.raw("SELECT * FROM grove_account(?)", [subject])
    ).rows[0].id;
    let options: InferenceOptions | undefined;
    let reauthorize: (() => Promise<unknown>) | undefined;
    const generation: GenerationProvider = {
      profile: "routing-writing-fixture",
      async generate(schema, _instructions, _sources, supplied) {
        options = supplied;
        await reauthorize?.();
        return schema.parse({
          alternatives: ["I'm Elias.", "My name's Elias.", "I am Elias."],
        });
      },
    };
    const service = new MemoryService(
      db,
      "routing-writing-cursor-secret-32-characters",
      undefined,
      { generation },
    );
    const owner = sessionPrincipal(accountId, subject);
    const clientId = randomUUID();
    const { connection } = await service.grant(
      owner,
      {
        name: "Routing writing fixture",
        capabilities: ["memory:read"],
        personal: true,
        allProjects: false,
        projectIds: [],
        writingEnabled: true,
      },
      { clientId },
    );
    const client: Principal = {
      accountId,
      subject,
      type: "oauth",
      clientId,
      connectionId: connection.id,
      issuedAt: Date.now(),
      capabilities: ["memory:read"],
    };
    const key = "31".repeat(32),
      notice = "Synthetic provider only; no live transmission.";
    const api = new WritingTools(service, key, notice),
      handlers = writingHandlers(service, key, worker, notice);
    const policy = (await api.describe(client)).policy;
    await api.consent(client, { policy, accepted: true });
    const input = () =>
      writingRequestSchema.parse({
        id: randomUUID(),
        sessionId: randomUUID(),
        language: "en",
        tool: "concise",
        sentence: "My name is Elias.",
      });
    const first = input();
    reauthorize = async () => {
      assert.equal(typeof options?.beforeAttempt, "function");
      await options!.beforeAttempt!();
    };
    await api.request(client, first);
    await runTask(worker, handlers, { id: first.id });
    assert.equal(typeof options?.beforeAttempt, "function");
    assert.equal((await api.get(client, first.id)).status, "completed");
    assert.equal(options?.routing?.accountId, accountId);
    assert.equal(options?.routing?.operationId, `writing:${first.id}`);
    assert.equal(options?.routing?.task, "write_preview");
    assert.equal(typeof options?.onAdditionalAttempt, "function");
    await api.cancel(client, first.id);
    const suspended = input();
    reauthorize = async () => {
      await options!.beforeAttempt!();
      await admin("accounts")
        .where({ id: accountId })
        .update({ adminSuspended: true });
      await assert.rejects(options!.beforeAttempt!());
    };
    await api.request(client, suspended);
    await runTask(worker, handlers, { id: suspended.id });
    assert.equal(
      (await admin("writing_requests").where({ id: suspended.id }).first())
        .status,
      "cancelled",
    );
    await admin("accounts")
      .where({ id: accountId })
      .update({ adminSuspended: false });
    const next = input();
    reauthorize = async () => {
      await options!.beforeAttempt!();
      await api.consent(client, { policy, accepted: false });
      await assert.rejects(options!.beforeAttempt!());
    };
    await api.request(client, next);
    await runTask(worker, handlers, { id: next.id });
    assert.equal((await api.get(client, next.id)).status, "cancelled");
    const row = await tenant(db, accountId, (trx) =>
      trx("writing_requests").where({ id: next.id }).first(),
    );
    assert.equal(row.inputCiphertext, null);
    assert.equal(row.resultCiphertext, null);
  } finally {
    await Promise.all([admin.destroy(), db.destroy(), worker.destroy()]);
    await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
    await authority.destroy();
  }
});
