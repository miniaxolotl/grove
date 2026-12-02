import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { createDatabase, tenant, type Knex } from "@lib/database";
import {
  MemoryService,
  sessionPrincipal,
  runTask,
  cleanupHandlers,
} from "@lib/memory";
import { rememberSchema, type Principal } from "@lib/shared/contracts";
import { createApp } from "../../packages/api/src/app.ts";

const source = process.env.TEST_MIGRATION_DATABASE_URL!;
assert(new URL(source).pathname.endsWith("_test"));
const authority = createDatabase(source),
  name = `grove_ask_jobs_${randomUUID().replaceAll("-", "")}_test`;
let owner: Knex, api: Knex, worker: Knex;
const key = "ab".repeat(32);
before(async () => {
  await authority.raw("CREATE DATABASE ??", [name]);
  const target = (uri: string) => {
    const url = new URL(uri);
    url.pathname = `/${name}`;
    return url.href;
  };
  owner = createDatabase(target(source));
  await owner.migrate.latest();
  api = createDatabase(target(process.env.TEST_DATABASE_URL!));
  worker = createDatabase(target(process.env.TEST_WORKER_DATABASE_URL!));
});
after(async () => {
  await Promise.all([owner?.destroy(), api?.destroy(), worker?.destroy()]);
  await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
  await authority.destroy();
});
async function fixture() {
  const subject = `ask_jobs_${randomUUID()}`;
  const {
    rows: [account],
  } = await api.raw("SELECT * FROM grove_account(?)", [subject]);
  const principal = {
    ...sessionPrincipal(account.id, subject),
    sessionId: randomUUID(),
    sessionExpiresAt: Date.now() + 600000,
  };
  const state = {
    calls: 0,
    hold: undefined as undefined | (() => Promise<void>),
  };
  const service = new MemoryService(
    api,
    "ask-jobs-cursor-secret-".repeat(2),
    undefined,
    {
      generation: {
        profile: "ask-jobs-fixture",
        async generate(schema, _instructions, sources, options) {
          state.calls++;
          await options?.beforeAttempt?.();
          await state.hold?.();
          return schema.parse({
            insufficient: false,
            statements: [
              {
                text: "The orchard opens in autumn.",
                sources: [{ id: sources[0].id, version: sources[0].version }],
              },
            ],
          });
        },
      },
    },
  );
  const note = await service.remember(
    principal,
    rememberSchema.parse({
      operationId: randomUUID(),
      content:
        "The orchard opens in autumn. PRIVATE_ASK_NOTE PRIVATE_ASK_QUERY",
      kind: "fact",
      source: { agent: "api" },
    }),
  );
  const background = new MemoryService(
    worker,
    service.cursorSecret,
    undefined,
    service.providers,
  );
  const app = createApp({
    memories: service,
    auth: { principal: async () => principal },
    origin: "https://api.example",
    siteUrl: "https://site.example",
    issuer: "https://issuer.example",
    webhookSecret: "fixture",
    ready: async () => {},
    askStagingKey: key,
  });
  return { service, background, principal, state, note, app };
}

test("HTTP stateless answers acknowledge queued work without model calls; search stays synchronous", async () => {
  const f = await fixture(),
    id = randomUUID();
  const answer = await f.app.request("/v1/ask", {
    method: "POST",
    body: JSON.stringify({ query: "orchard" }),
  });
  assert.equal(answer.status, 202);
  const accepted = (await answer.json()).data;
  assert.equal(accepted.status, "queued");
  assert.equal(accepted.result, null);
  assert.match(accepted.id, /^[\da-f-]{36}$/);
  assert.equal(f.state.calls, 0);
  const search = await f.app.request("/v1/ask", {
    method: "POST",
    body: JSON.stringify({ query: "orchard", mode: "search", operationId: id }),
  });
  assert.equal(search.status, 200);
  assert.equal((await search.json()).data.status, "search");
  assert.equal(f.state.calls, 0);
});

test("encrypted answer acceptance and replay bind one worker command without plaintext task payloads", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    jobs = new AskJobs(f.service, key),
    input = { query: "orchard PRIVATE_ASK_QUERY", operationId: randomUUID() };
  const accepted = await jobs.request(f.principal, input);
  assert.equal(accepted.status, "queued");
  assert.equal(f.state.calls, 0);
  assert.deepEqual(
    (await owner("background_tasks").where({ id: accepted.id }).first())
      .payload,
    { commandId: accepted.id },
  );
  let row = await owner("ask_commands").where({ id: accepted.id }).first();
  assert(row.inputCiphertext);
  assert(!JSON.stringify(row).includes("PRIVATE_ASK_QUERY"));
  assert(!JSON.stringify(row).includes("PRIVATE_ASK_NOTE"));
  assert.deepEqual(await jobs.request(f.principal, input), accepted);
  await assert.rejects(
    jobs.request(f.principal, { ...input, query: "changed" }),
    { code: "operation_conflict" },
  );
  await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
  const result = await jobs.get(f.principal, accepted.id);
  assert.equal(result.status, "completed");
  assert.equal(result.result?.status, "ready");
  assert.equal(f.state.calls, 1);
  assert.deepEqual(
    result.result?.sources.map((s) => s.id),
    [f.note.id],
  );
  row = await owner("ask_commands").where({ id: accepted.id }).first();
  assert.equal(row.inputCiphertext, null);
  assert(row.resultCiphertext);
  assert(!JSON.stringify(row).includes("PRIVATE_ASK_NOTE"));
  await jobs.request(f.principal, input);
  await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
  assert.equal(f.state.calls, 1);
  await assert.rejects(
    jobs.get({ ...f.principal, sessionId: randomUUID() }, accepted.id),
    { code: "not_found" },
  );
  const other = await fixture();
  await assert.rejects(jobs.get(other.principal, accepted.id), {
    code: "not_found",
  });
});

test("answer cancellation tombstones reject a delayed POST and erase accepted scratch", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    jobs = new AskJobs(f.service, key),
    id = randomUUID();
  await jobs.cancel(f.principal, id);
  await assert.rejects(
    jobs.request(f.principal, { operationId: id, query: "orchard" }),
    { code: "ask_cancelled" },
  );
  const accepted = await jobs.request(f.principal, { query: "orchard" });
  await jobs.cancel(f.principal, accepted.id);
  await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
  assert.equal(f.state.calls, 0);
  const row = await owner("ask_commands").where({ id: accepted.id }).first();
  assert.equal(row.inputCiphertext, null);
  assert.equal(row.status, "cancelled");
});

test("a reclaimed dispatched answer is uncertain rather than a second paid send", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    jobs = new AskJobs(f.service, key),
    accepted = await jobs.request(f.principal, { query: "orchard" });
  await owner("ask_commands")
    .where({ id: accepted.id })
    .update({ providerStartedAt: owner.fn.now(), status: "processing" });
  await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
  assert.equal((await jobs.get(f.principal, accepted.id)).status, "uncertain");
  assert.equal(f.state.calls, 0);
  assert.equal(
    (await owner("ask_commands").where({ id: accepted.id }).first())
      .inputCiphertext,
    null,
  );
});

test("answer expiry schedules bounded erasure and account cleanup removes commands but retains notes", async () => {
  const { AskJobs, askHandlers, expireAskCommands } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    jobs = new AskJobs(f.service, key),
    accepted = await jobs.request(f.principal, { query: "orchard" });
  await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
  await owner("ask_commands")
    .where({ id: accepted.id })
    .update({
      createdAt: owner.raw("now()-interval '2 minutes'"),
      expiresAt: owner.raw("now()-interval '1 minute'"),
    });
  assert(
    (await worker.raw("SELECT grove_schedule_cleanup() AS scheduled")).rows[0]
      .scheduled > 0,
  );
  await tenant(worker, f.principal.accountId, (trx) => expireAskCommands(trx));
  const row = await owner("ask_commands").where({ id: accepted.id }).first();
  assert.equal(row.resultCiphertext, null);
  assert.equal(row.inputCiphertext, null);
  assert.equal(row.sessionId, null);
  assert.equal((await jobs.get(f.principal, accepted.id)).status, "expired");
  await jobs.cancel(f.principal, randomUUID());
  await f.service.deleteAccount(f.principal);
  const cleanup = await owner("background_tasks")
    .where({ accountId: f.principal.accountId, kind: "account_cleanup" })
    .first();
  for (let i = 0; i < 30; i++)
    await runTask(
      worker,
      cleanupHandlers(worker, async () => {}),
      { id: cleanup.id },
    );
  for (const table of ["ask_commands", "ask_cancellations"])
    assert.equal(
      (await owner(table).where({ accountId: f.principal.accountId })).length,
      0,
    );
  assert(
    (await owner("memories").where({ id: f.note.id }).first()).content.includes(
      "PRIVATE_ASK_NOTE",
    ),
  );
});

test("stateless answers require dedicated staging configuration; no silent synchronous fallback", async () => {
  const { AskJobs } = await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture();
  for (const invalid of [undefined, "bad-key"])
    await assert.rejects(
      new AskJobs(f.service, invalid).request(f.principal, {
        query: "orchard",
      }),
      { code: "ask_unavailable" },
    );
  assert.equal(f.state.calls, 0);
});

test("current session, scope, source, preferences, epoch and exact lease fence late answer publication", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  for (const change of [
    "session",
    "source",
    "preference",
    "epoch",
    "lease",
    "cancel",
  ] as const) {
    const f = await fixture(),
      jobs = new AskJobs(f.service, key),
      accepted = await jobs.request(f.principal, { query: "orchard" });
    f.state.hold = async () => {
      if (change === "session")
        await owner("session_revocations").insert({
          id: f.principal.sessionId,
        });
      if (change === "source")
        await f.service.remember(
          f.principal,
          rememberSchema.parse({
            operationId: randomUUID(),
            id: f.note.id,
            expectedVersion: f.note.version,
            content: "The orchard closes in autumn.",
            source: { agent: "api" },
          }),
        );
      if (change === "preference") {
        await f.service.settings(f.principal, { askEnabled: false });
        await f.service.settings(f.principal, { askEnabled: true });
      }
      if (change === "epoch")
        await owner("processing_control").increment("epoch", 1);
      if (change === "lease")
        await owner("background_tasks")
          .where({ id: accepted.id })
          .update({ leaseUntil: owner.raw("now()-interval '1 second'") });
      if (change === "cancel") await jobs.cancel(f.principal, accepted.id);
    };
    const handlers = askHandlers(f.background, key);
    await runTask(worker, handlers, { id: accepted.id });
    let row = await owner("ask_commands").where({ id: accepted.id }).first();
    assert.equal(row.resultCiphertext, null);
    if (change === "lease") {
      await owner("background_tasks").where({ id: accepted.id }).update({
        status: "pending",
        leaseId: null,
        leaseUntil: null,
        dueAt: owner.fn.now(),
      });
      await runTask(worker, handlers, { id: accepted.id });
      row = await owner("ask_commands").where({ id: accepted.id }).first();
      assert.equal(row.status, "uncertain");
    }
    assert.equal(f.state.calls, 1);
    assert.equal(row.inputCiphertext, null);
  }
});

test("narrowing then restoring a connection cannot revive an encrypted completed answer", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    grant = await f.service.grant(
      f.principal,
      {
        name: "Read orchard",
        capabilities: ["memory:read"],
        personal: true,
        allProjects: false,
        projectIds: [],
      },
      { key: true },
    );
  const principal: Principal = {
    accountId: f.principal.accountId,
    subject: f.principal.subject,
    type: "key",
    connectionId: grant.connection.id,
    capabilities: ["memory:read"],
  };
  const jobs = new AskJobs(f.service, key),
    accepted = await jobs.request(principal, { query: "orchard" });
  await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
  assert.equal((await jobs.get(principal, accepted.id)).status, "completed");
  await owner("connections")
    .where({ id: grant.connection.id })
    .update({ personal: false });
  await owner("connections")
    .where({ id: grant.connection.id })
    .update({ personal: true });
  assert.equal((await jobs.get(principal, accepted.id)).status, "cancelled");
  assert.equal(
    (await owner("ask_commands").where({ id: accepted.id }).first())
      .resultCiphertext,
    null,
  );
});

test("ciphertext authentication binds both request and result to the exact account, operation and direction", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    jobs = new AskJobs(f.service, key),
    a = await jobs.request(f.principal, { query: "orchard" }),
    b = await jobs.request(f.principal, { query: "orchard" });
  await runTask(worker, askHandlers(f.background, key), { id: a.id });
  const encrypted = (await owner("ask_commands").where({ id: a.id }).first())
    .resultCiphertext;
  await owner("ask_commands")
    .where({ id: b.id })
    .update({ inputCiphertext: encrypted });
  await runTask(worker, askHandlers(f.background, key), { id: b.id });
  assert.equal((await jobs.get(f.principal, b.id)).status, "failed");
  assert.equal(f.state.calls, 1);
  const c = await jobs.request(f.principal, { query: "orchard" });
  await runTask(worker, askHandlers(f.background, key), { id: c.id });
  await owner("ask_commands")
    .where({ id: c.id })
    .update({ resultCiphertext: encrypted });
  assert.equal((await jobs.get(f.principal, c.id)).status, "cancelled");
  assert.equal(
    (await owner("ask_commands").where({ id: c.id }).first()).resultCiphertext,
    null,
  );
});

test("answer routing admission, action, encrypted input and task roll back as one command", async () => {
  const { AskJobs } = await import("../../lib/memory/src/ask-jobs.ts");
  const { generationRoutingManifestSchema } =
    await import("@lib/shared/models");
  const f = await fixture(),
    other = await fixture(),
    id = randomUUID();
  const limits = {
    maxAttempts: 4,
    maxQualityEscalations: 1,
    maxBudgetMicros: 1000,
    maxAccountDailyMicros: 10000,
    maxInstallationDailyMicros: 100000,
    deadlineMs: 180000,
  };
  const manifest = generationRoutingManifestSchema.parse({
    revision: "ask-atomic-fixture",
    limits,
    qualifications: [],
  });
  f.service.providers.generation!.routingAdmission = async () => ({
    ...limits,
    snapshot: { policy: manifest.policy, manifest },
  });
  await owner("background_tasks").insert({
    id,
    accountId: other.principal.accountId,
    kind: "export",
    dedupeKey: id,
  });
  await assert.rejects(
    new AskJobs(f.service, key).request(f.principal, {
      operationId: id,
      query: "orchard",
    }),
  );
  for (const table of ["ask_commands", "routing_operations", "action_usage"])
    assert.equal(
      (await owner(table).where({ accountId: f.principal.accountId })).length,
      0,
    );
  assert.equal(f.state.calls, 0);
});

test("stateless answer sends use one pinned routing operation and reject invented evidence before settlement", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const { generationRoutingManifestSchema } =
    await import("@lib/shared/models");
  const f = await fixture(),
    id = randomUUID(),
    original = f.service.providers.generation!;
  const limits = {
    maxAttempts: 4,
    maxQualityEscalations: 1,
    maxBudgetMicros: 1000,
    maxAccountDailyMicros: 10000,
    maxInstallationDailyMicros: 100000,
    deadlineMs: 180000,
  };
  const manifest = generationRoutingManifestSchema.parse({
    revision: "ask-route-fixture",
    limits,
    qualifications: [],
  });
  f.service.providers.generation = {
    ...original,
    routingAdmission: async () => ({
      ...limits,
      snapshot: { policy: manifest.policy, manifest },
    }),
    cacheIdentity: async (_account, operation) => {
      assert.equal(operation, `ask:${id}`);
      return "ask-policy-v1";
    },
    async generate(schema, instructions, sources, options) {
      assert.equal(options?.routing?.operationId, `ask:${id}`);
      assert.equal(options?.routing?.task, "ask_answer");
      await options!.beforeAttempt!();
      const result = await original.generate(
        schema,
        instructions,
        sources,
        options,
      );
      options!.validateGeneration!(result);
      assert.throws(() =>
        options!.validateGeneration!({
          insufficient: false,
          statements: [
            { text: "Invented", sources: [{ id: randomUUID(), version: 1 }] },
          ],
        }),
      );
      return result;
    },
  };
  f.background.providers.generation = f.service.providers.generation;
  const jobs = new AskJobs(f.service, key);
  await jobs.request(f.principal, { query: "orchard", operationId: id });
  assert.equal(
    (
      await owner("routing_operations").where({
        accountId: f.principal.accountId,
      })
    ).length,
    1,
  );
  await runTask(worker, askHandlers(f.background, key), { id });
  assert.equal((await jobs.get(f.principal, id)).status, "completed");
  assert.equal(f.state.calls, 1);
});

test("naturally expired sources cannot be sent in a fallback or exposed by a completed answer", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  for (const phase of ["send", "observe"]) {
    const f = await fixture(),
      jobs = new AskJobs(f.service, key),
      original = f.service.providers.generation!;
    const expire = () =>
      owner("memories")
        .where({ id: f.note.id })
        .update({
          retentionDays: 1,
          expiresAt: owner.raw("now()-interval '1 second'"),
          purgeAt: owner.raw("now()+interval '60 days'"),
        });
    let prevented = false;
    if (phase === "send") {
      f.background.providers.generation = {
        ...original,
        async generate(schema, instructions, sources, options) {
          await expire();
          try {
            await options!.beforeAttempt!();
          } catch (error) {
            prevented = true;
            throw error;
          }
          return original.generate(schema, instructions, sources, options);
        },
      };
    }
    const accepted = await jobs.request(f.principal, { query: "orchard" });
    await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
    if (phase === "send") {
      assert(prevented);
      assert.equal(f.state.calls, 0);
    } else await expire();
    assert.equal((await jobs.get(f.principal, accepted.id)).result, null);
    assert.equal(
      (await owner("ask_commands").where({ id: accepted.id }).first())
        .resultCiphertext,
      null,
    );
  }
});

test("Ask staging configuration is optional and never reuses a service secret", async () => {
  const { readServerEnvironment } = await import("@lib/environment");
  const base = {
    DATABASE_URL: "postgresql://test:test@127.0.0.1/ask_test",
    CURSOR_SECRET: "cd".repeat(32),
    API_ORIGIN: "http://localhost:8787",
    SITE_URL: "http://localhost:3000",
    CLERK_PUBLISHABLE_KEY: "pk_test_fixture",
    CLERK_SECRET_KEY: "sk_test_fixture",
    CLERK_ISSUER: "https://clerk.example.test",
    CLERK_WEBHOOK_SIGNING_SECRET: "fixture",
  };
  assert.equal(readServerEnvironment(base).ASK_STAGING_KEY, undefined);
  assert.equal(
    readServerEnvironment({ ...base, ASK_STAGING_KEY: key }).ASK_STAGING_KEY,
    key,
  );
  assert.throws(
    () => readServerEnvironment({ ...base, ASK_STAGING_KEY: "invalid" }),
    /ASK_STAGING_KEY/,
  );
  for (const serviceKey of [
    "CURSOR_SECRET",
    "MODEL_SETTINGS_KEY",
    "SHARE_LINK_KEY",
    "DELETION_RECEIPT_KEY",
  ])
    assert.throws(
      () =>
        readServerEnvironment({
          ...base,
          ASK_STAGING_KEY: key,
          [serviceKey]: key.toUpperCase(),
        }),
      /dedicated/,
    );
});

test("non-session answers retain the exact authorized connection scope and OAuth issuance", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  for (const type of ["key", "oauth"] as const) {
    const f = await fixture();
    const project = await f.service.project(f.principal, {
      name: "Orchard",
      identity: randomUUID(),
    });
    const visible = await f.service.remember(
      f.principal,
      rememberSchema.parse({
        operationId: randomUUID(),
        content: "The orchard opens in autumn.",
        projectId: project.id,
        source: { agent: "api" },
      }),
    );
    const clientId = type === "oauth" ? "ask-oauth-fixture" : undefined;
    const grant = await f.service.grant(
      f.principal,
      {
        name: "Read one notebook",
        capabilities: ["memory:read"],
        personal: false,
        allProjects: false,
        projectIds: [project.id],
      },
      type === "key" ? { key: true } : { clientId },
    );
    const principal: Principal = {
      accountId: f.principal.accountId,
      subject: f.principal.subject,
      type,
      connectionId: grant.connection.id,
      capabilities: ["memory:read"],
      ...(clientId ? { clientId, issuedAt: Date.now() } : {}),
    };
    const jobs = new AskJobs(f.service, key),
      accepted = await jobs.request(principal, { query: "orchard" });
    await runTask(worker, askHandlers(f.background, key), { id: accepted.id });
    assert.deepEqual(
      (await jobs.get(principal, accepted.id)).result?.sources.map((s) => s.id),
      [visible.id],
    );
    const pending = await jobs.request(principal, { query: "orchard" });
    await f.service.revoke(f.principal, grant.connection.id);
    await runTask(worker, askHandlers(f.background, key), { id: pending.id });
    assert.equal(f.state.calls, 1);
    await assert.rejects(jobs.get(principal, accepted.id));
    for (const id of [accepted.id, pending.id]) {
      const row = await owner("ask_commands").where({ id }).first();
      assert.equal(row.inputCiphertext, null);
      assert.equal(row.resultCiphertext, null);
    }
  }
});

test("status reads and cancellation over HTTP never send another question", async () => {
  const { askHandlers } = await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    id = randomUUID();
  assert.equal(
    (
      await f.app.request("/v1/ask", {
        method: "POST",
        body: JSON.stringify({ query: "orchard", operationId: id }),
      })
    ).status,
    202,
  );
  await runTask(worker, askHandlers(f.background, key), { id });
  const get = await f.app.request(`/v1/ask/${id}`);
  assert.equal(get.status, 200);
  assert.equal((await get.json()).data.status, "completed");
  assert.equal(
    (
      await f.app.request(`/v1/ask/${id}/cancel`, {
        method: "POST",
        body: "{}",
      })
    ).status,
    200,
  );
  assert.equal(
    (await (await f.app.request(`/v1/ask/${id}`)).json()).data.result,
    null,
  );
  assert.equal(f.state.calls, 1);
  assert.equal((await f.app.request("/v1/ask/not-a-uuid")).status, 400);
});

test("durable answer cache reuse settles the existing single-action allowance once per request", async () => {
  const { AskJobs, askHandlers } =
    await import("../../lib/memory/src/ask-jobs.ts");
  const { configureBillingQuotas } = await import("@lib/memory");
  const f = await fixture(),
    jobs = new AskJobs(f.service, key);
  for (const db of [api, worker])
    configureBillingQuotas(db, { enabled: async () => true, priceIds: [] });
  try {
    const ids: string[] = [];
    for (let index = 0; index < 2; index++) {
      const accepted = await jobs.request(f.principal, { query: "orchard" });
      ids.push(accepted.id);
      await runTask(worker, askHandlers(f.background, key), {
        id: accepted.id,
      });
      const result = await jobs.get(f.principal, accepted.id);
      assert.equal(result.status, "completed");
      assert.equal(result.result?.usage?.actions, index ? 0.2 : 1);
      assert.equal(result.result?.usage?.status, index ? "cached" : "fresh");
      await jobs.get(f.principal, accepted.id);
    }
    assert.equal(f.state.calls, 1);
    const rows = await owner("action_usage")
      .where({ accountId: f.principal.accountId, metric: "ask" })
      .orderBy("units", "desc");
    assert.deepEqual(
      rows.map((row) => row.units),
      [5, 1],
    );
    assert(rows.every((row) => row.status === "completed"));
    assert.deepEqual(
      new Set(rows.map((row) => row.operation)),
      new Set(ids.map((id) => `ask:${id}`)),
    );
  } finally {
    for (const db of [api, worker])
      configureBillingQuotas(db, { enabled: async () => false, priceIds: [] });
  }
});

test("stateless answer admission reuses the shared HTTP Idempotency-Key contract", async () => {
  const f = await fixture(),
    id = randomUUID();
  const response = await f.app.request("/v1/ask", {
    method: "POST",
    headers: { "Idempotency-Key": id },
    body: JSON.stringify({ query: "orchard" }),
  });
  assert.equal(response.status, 202);
  assert.equal((await response.json()).data.id, id);
  assert.equal(
    (
      await f.app.request("/v1/ask", {
        method: "POST",
        headers: { "Idempotency-Key": id },
        body: JSON.stringify({ query: "orchard", operationId: randomUUID() }),
      })
    ).status,
    400,
  );
  assert.equal(f.state.calls, 0);
});

test("answer staging forces tenant isolation and bounds accepted work even without billing", async () => {
  const { AskJobs } = await import("../../lib/memory/src/ask-jobs.ts");
  const f = await fixture(),
    other = await fixture(),
    jobs = new AskJobs(f.service, key);
  await assert.rejects(
    jobs.request({ ...f.principal, capabilities: [] }, { query: "orchard" }),
    { code: "forbidden" },
  );
  const first = await jobs.request(f.principal, { query: "orchard" });
  for (const db of [api, worker])
    await tenant(db, other.principal.accountId, async (trx) => {
      assert.equal(
        (await trx("ask_commands").where({ id: first.id })).length,
        0,
      );
      assert.equal(
        await trx("ask_commands")
          .where({ id: first.id })
          .update({ status: "completed" }),
        0,
      );
    });
  for (let i = 1; i < 10; i++)
    await jobs.request(f.principal, { query: "orchard" });
  await assert.rejects(jobs.request(f.principal, { query: "orchard" }), {
    code: "queue_full",
  });
  assert.equal(f.state.calls, 0);
});
