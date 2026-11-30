import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase, migrationSource, tenant } from "@lib/database";
import { RoutingLedger } from "@lib/memory";
import { generationRoutingManifestSchema } from "@lib/shared/models";

test("055→056 preserves pinned limits, settled costs and replay guards while admitting distinct checkpoints", async () => {
  const source = process.env.TEST_MIGRATION_DATABASE_URL!;
  assert(source && new URL(source).pathname.endsWith("_test"));
  const authority = createDatabase(source),
    name = `grove_stage_upgrade_${randomUUID().replaceAll("-", "")}_test`;
  await authority.raw("CREATE DATABASE ??", [name]);
  const target = (input: string) => {
    const url = new URL(input);
    url.pathname = `/${name}`;
    return url.href;
  };
  const owner = createDatabase(target(source)),
    runtime = createDatabase(target(process.env.TEST_DATABASE_URL!));
  try {
    const migrations = await migrationSource.getMigrations([]);
    await owner.migrate.latest({
      migrationSource: {
        ...migrationSource,
        getMigrations: async () =>
          migrations.filter((m) => m.name <= "20261130_055_routing_ledger"),
      },
    });
    const accountId = (
      await runtime.raw("SELECT * FROM grove_account(?)", [randomUUID()])
    ).rows[0].id;
    const limits = {
      maxAttempts: 3,
      maxQualityEscalations: 1,
      maxBudgetMicros: 100,
      maxAccountDailyMicros: 1000,
      maxInstallationDailyMicros: 10000,
      deadlineMs: 30000,
    };
    const manifest = generationRoutingManifestSchema.parse({
      revision: "fixture",
      limits,
      qualifications: [],
    });
    const ledger = new RoutingLedger(runtime),
      identity = randomUUID();
    await ledger.open(accountId, identity, {
      ...limits,
      snapshot: { policy: manifest.policy, manifest },
    });
    const [before] = await owner("routing_operations").where({ accountId });
    await owner("routing_control").update({
      enabled: true,
      dailyMicros: 10000,
      accountDailyMicros: 1000,
      providerKeys: JSON.stringify({ deepinfra: "a".repeat(64) }),
    });
    const spec = {
      stage: "ask_answer" as const,
      complexity: "simple" as const,
      candidate: "llama-3.1-8b" as const,
      providerKey: "a".repeat(64),
      inputHash: "b".repeat(64),
      effort: "omit" as const,
      requestedEffort: "omit" as const,
      reservedInputTokens: 100,
      maxOutputTokens: 4096,
      reason: "primary" as const,
      quality: false,
      reserveMicros: 40,
    };
    const lease = await tenant(
      runtime,
      accountId,
      async (trx) =>
        (
          await trx.raw("SELECT grove_routing_reserve(?,?::jsonb) AS result", [
            before.key,
            JSON.stringify(spec),
          ])
        ).rows[0].result,
    );
    assert(lease.id);
    await ledger.settle(accountId, lease, {
      outcome: "succeeded",
      costMicros: 20,
    });
    const original = await owner("routing_attempts")
      .where({ id: lease.id })
      .first();
    await owner.migrate.latest({
      migrationSource: {
        ...migrationSource,
        getMigrations: async () =>
          migrations.filter((m) => m.name <= "20261130_056_routing_stages"),
      },
    });
    assert.deepEqual(
      await owner("routing_operations").where({ accountId }).first(),
      before,
    );
    const upgraded = await owner("routing_attempts")
      .where({ id: lease.id })
      .first();
    assert.equal(upgraded.stageKey, "default");
    for (const field of Object.keys(original))
      assert.deepEqual(upgraded[field], original[field], field);
    await owner("routing_control").update({ manifestKey: "c".repeat(64) });
    const next = { ...spec, manifestKey: "c".repeat(64) };
    await assert.rejects(ledger.reserve(accountId, identity, next), {
      code: "routing_reconciliation_required",
    });
    await assert.rejects(
      ledger.reserve(accountId, identity, {
        ...next,
        inputHash: "d".repeat(64),
      }),
      { code: "routing_input_changed" },
    );
    await ledger.reserve(accountId, identity, {
      ...next,
      stageKey: "reduce:1",
      inputHash: "d".repeat(64),
    });
    assert.equal((await ledger.inspect(accountId, identity))?.spentMicros, 60);
  } finally {
    await Promise.all([owner.destroy(), runtime.destroy()]);
    await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
    await authority.destroy();
  }
});
