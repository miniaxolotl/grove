import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase, type Knex } from "@lib/database";
import { MemoryService, sessionPrincipal } from "@lib/memory";
import { readServerEnvironment } from "@lib/environment";
import {
  generationRoutingManifestSchema,
  generationRoutingPolicySchema,
} from "@lib/shared/models";
import {
  ModelRegistry,
  environmentModels,
} from "../../packages/api/src/models.ts";

const source = process.env.TEST_MIGRATION_DATABASE_URL!;
assert(source && new URL(source).pathname.endsWith("_test"));
const authority = createDatabase(source),
  name = `grove_route_settings_${randomUUID().replaceAll("-", "")}_test`;
let db: Knex, worker: Knex, owner: Knex, service: MemoryService;
const subject = randomUUID();
let principal: ReturnType<typeof sessionPrincipal>;
before(async () => {
  await authority.raw("CREATE DATABASE ??", [name]);
  const target = (input: string) => {
    const uri = new URL(input);
    uri.pathname = `/${name}`;
    return uri.href;
  };
  owner = createDatabase(target(source));
  await owner.migrate.latest();
  db = createDatabase(target(process.env.TEST_DATABASE_URL!));
  worker = createDatabase(target(process.env.TEST_WORKER_DATABASE_URL!));
  const accountId = (await db.raw("SELECT * FROM grove_account(?)", [subject]))
    .rows[0].id;
  principal = sessionPrincipal(accountId, subject);
  service = new MemoryService(
    db,
    "routing-settings-cursor-secret-32-characters",
  );
});
after(async () => {
  await Promise.all([db?.destroy(), worker?.destroy(), owner?.destroy()]);
  await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
  await authority.destroy();
});
const manifest = generationRoutingManifestSchema.parse({
  revision: "fixture-v1",
  qualifications: [],
  limits: {
    maxAttempts: 3,
    maxQualityEscalations: 1,
    deadlineMs: 60000,
    maxBudgetMicros: 1000,
    maxAccountDailyMicros: 10000,
    maxInstallationDailyMicros: 100000,
  },
});
const env = (overrides: Record<string, string> = {}) =>
  readServerEnvironment({
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    API_ORIGIN: "http://localhost:26080",
    SITE_URL: "http://localhost:3000",
    CLERK_ISSUER: "https://clerk.example.test",
    CLERK_SECRET_KEY: "sk_test",
    CLERK_PUBLISHABLE_KEY: "pk_test",
    CLERK_WEBHOOK_SIGNING_SECRET: "fixture",
    CURSOR_SECRET: "routing-settings-cursor-secret-32-characters",
    EMBEDDING_MODE: "disabled",
    MODEL_ADMIN_SUBJECTS: subject,
    MODEL_SETTINGS_KEY: "ab".repeat(32),
    DEEPINFRA_API_KEY: "PRIVATE_DEEPINFRA",
    MINIMAX_API_KEY: "PRIVATE_MINIMAX",
    ...overrides,
  });

test("deployment-managed Cloud routing parses a bounded manifest without granting ordinary edits", async () => {
  const settings = env({
    GROVE_EDITION: "cloud",
    GENERATION_ROUTING_MANIFEST: JSON.stringify(manifest),
  });
  assert.deepEqual(
    environmentModels(settings).generation.routing,
    manifest.policy,
  );
  const registry = new ModelRegistry(db, settings, service);
  assert.equal(registry.canEdit(principal), false);
  await assert.rejects(
    registry.save(principal, {
      expectedVersion: 0,
      config: environmentModels(settings),
      clearKeys: [],
    }),
    { code: "forbidden" },
  );
  assert.throws(() => env({ GENERATION_ROUTING_MANIFEST: "not-json" }));
  assert.throws(() =>
    env({
      GENERATION_ROUTING_MANIFEST: JSON.stringify({
        ...manifest,
        apiKey: "PRIVATE",
      }),
    }),
  );
});

test("self-hosted routing edits are encrypted, versioned and audited without global reprocessing", async () => {
  const registry = new ModelRegistry(db, env(), service);
  await registry.refresh();
  const config = environmentModels(env());
  config.generation.routing = generationRoutingPolicySchema.parse({});
  const before = await owner("processing_control").first();
  await registry.save(principal, { expectedVersion: 0, config, clearKeys: [] });
  await registry.refresh();
  config.generation.routing.candidates[1].maximumEffort = "high";
  config.generation.routing.candidates[1].defaultEffort = "medium";
  config.generation.routing.candidates[1].weight = 71;
  await registry.save(principal, { expectedVersion: 1, config, clearKeys: [] });
  await registry.refresh();
  const saved = (await registry.load()).config.generation.routing;
  assert.equal(saved?.revision, 2);
  assert.equal(saved?.candidates[1].defaultEffort, "medium");
  assert.deepEqual(await owner("processing_control").first(), before);
  const audits = await owner("routing_policy_revisions");
  assert(audits.length >= 1);
  assert(!JSON.stringify(audits).includes("PRIVATE"));
  assert(
    !JSON.stringify(await owner("model_settings").first()).includes("medium"),
  );
  await assert.rejects(
    registry.save(principal, { expectedVersion: 1, config, clearKeys: [] }),
    { code: "version_conflict" },
  );
  await assert.rejects(
    registry.save(
      { ...principal, type: "key" },
      { expectedVersion: 2, config, clearKeys: [] },
    ),
    { code: "forbidden" },
  );
});

test("enabling unqualified routing cannot overwrite the saved settings or fall back to legacy", async () => {
  const registry = new ModelRegistry(db, env(), service);
  await registry.refresh();
  const previous = await registry.load();
  const config = structuredClone(previous.config);
  config.generation.routing = {
    ...generationRoutingPolicySchema.parse({}),
    enabled: true,
  };
  await assert.rejects(
    registry.save(principal, {
      expectedVersion: previous.version,
      config,
      clearKeys: [],
    }),
    { code: "routing_qualification_required" },
  );
  assert.deepEqual(await registry.load(), previous);
});

test("two authorized administrators cannot both save the same stale installation version", async () => {
  const secondSubject = randomUUID();
  const accountId = (
    await db.raw("SELECT * FROM grove_account(?)", [secondSubject])
  ).rows[0].id;
  const second = sessionPrincipal(accountId, secondSubject);
  const environment = env({
    MODEL_ADMIN_SUBJECTS: `${subject},${secondSubject}`,
  });
  const a = new ModelRegistry(db, environment, service),
    b = new ModelRegistry(db, environment, service);
  const previous = await a.load();
  const configs = [73, 74].map((weight) => {
    const config = structuredClone(previous.config);
    config.generation.routing!.candidates[1].weight = weight;
    return config;
  });
  const results = await Promise.allSettled([
    a.save(principal, {
      expectedVersion: previous.version,
      config: configs[0],
      clearKeys: [],
    }),
    b.save(second, {
      expectedVersion: previous.version,
      config: configs[1],
      clearKeys: [],
    }),
  ]);
  assert.equal(
    results.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const rejected = results.find((result) => result.status === "rejected");
  assert(rejected?.status === "rejected");
  assert.equal(rejected.reason.code, "version_conflict");
  assert.equal((await a.load()).version, previous.version + 1);
});

test("the API publishes routing admission and worker replicas only consume it", async () => {
  const configured = env({
    GROVE_EDITION: "cloud",
    GENERATION_ROUTING_MANIFEST: JSON.stringify({
      ...manifest,
      policy: { ...manifest.policy, enabled: true },
    }),
  });
  const registry = new ModelRegistry(db, configured, service);
  assert.equal(typeof registry.publishRouting, "function");
  await registry.publishRouting();
  await registry.refresh();
  assert(service.providers.generation?.cacheIdentity);
  const published = await owner("routing_control").first();
  assert.equal(published.enabled, true);
  assert.equal(
    Number(published.dailyMicros),
    manifest.limits.maxInstallationDailyMicros,
  );
  assert.equal(typeof published.manifestKey, "string");
  assert(!JSON.stringify(published).includes("PRIVATE"));
  assert.equal(
    registry.describe(principal).profiles.generation,
    service.providers.generation.profile,
  );
  const replicaService = new MemoryService(
    worker,
    "routing-settings-cursor-secret-32-characters",
  );
  const replica = new ModelRegistry(worker, configured, replicaService);
  await replica.refresh();
  assert.equal(
    replicaService.providers.generation?.profile,
    service.providers.generation.profile,
  );
  assert.deepEqual(await owner("routing_control").first(), published);
  await assert.rejects(replica.publishRouting(), /permission denied/);
  await assert.rejects(
    replicaService.providers.generation!.generate(
      (await import("@lib/shared/models")).organizationSchema,
      "Fixture",
      [],
      {
        routing: {
          accountId: principal.accountId,
          operationId: randomUUID(),
          task: "summary",
          complexity: "standard",
        },
        beforeAttempt: async () => {},
      },
    ),
    { code: "routing_unavailable" },
  );
  const changed = new ModelRegistry(
    db,
    env({ GROVE_EDITION: "cloud" }),
    service,
  );
  await changed.publishRouting();
  await assert.rejects(
    replicaService.providers.generation!.generate(
      (await import("@lib/shared/models")).organizationSchema,
      "Fixture",
      [],
      {
        routing: {
          accountId: principal.accountId,
          operationId: randomUUID(),
          task: "summary",
          complexity: "standard",
        },
        beforeAttempt: async () => {},
      },
    ),
    { code: "routing_policy_revoked" },
  );
});

for (const change of ["policy", "credentials"] as const)
  test(`stale worker admission honors newly published ${change}`, async () => {
    const original = {
      ...manifest,
      policy: { ...manifest.policy, enabled: true },
    };
    const configured = env({
      GROVE_EDITION: "cloud",
      GENERATION_ROUTING_MANIFEST: JSON.stringify(original),
    });
    const publisher = new ModelRegistry(db, configured, service);
    await publisher.publishRouting();
    const replicaService = new MemoryService(
      worker,
      "routing-settings-cursor-secret-32-characters",
    );
    const replica = new ModelRegistry(worker, configured, replicaService);
    await replica.refresh();
    await replicaService.providers.generation!.routingAdmission!();
    const updated = new ModelRegistry(
      db,
      env({
        GROVE_EDITION: "cloud",
        GENERATION_ROUTING_MANIFEST: JSON.stringify({
          ...original,
          ...(change === "policy" ? { revokedPolicyRevisions: [1] } : {}),
        }),
        ...(change === "credentials"
          ? { DEEPINFRA_API_KEY: "PRIVATE_ROTATED_KEY" }
          : {}),
      }),
      service,
    );
    await updated.publishRouting();
    await assert.rejects(
      replicaService.providers.generation!.routingAdmission!(),
      { code: "routing_policy_revoked" },
    );
  });
