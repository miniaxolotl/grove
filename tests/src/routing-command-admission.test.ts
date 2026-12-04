import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createDatabase, tenant } from "@lib/database";
import { RoutingLedger } from "@lib/memory";
import { generationRoutingManifestSchema } from "@lib/shared/models";

test("durable command and routing snapshot admission commit or roll back in the same tenant transaction", async () => {
  const source = process.env.TEST_MIGRATION_DATABASE_URL!;
  assert(new URL(source).pathname.endsWith("_test"));
  const authority = createDatabase(source),
    name = `grove_command_admission_${randomUUID().replaceAll("-", "")}_test`;
  await authority.raw("CREATE DATABASE ??", [name]);
  const target = (input: string) => {
    const url = new URL(input);
    url.pathname = `/${name}`;
    return url.href;
  };
  const owner = createDatabase(target(source)),
    api = createDatabase(target(process.env.TEST_DATABASE_URL!));
  try {
    await owner.migrate.latest();
    const accountId = (
      await api.raw("SELECT * FROM grove_account(?)", [randomUUID()])
    ).rows[0].id;
    const otherId = (
      await api.raw("SELECT * FROM grove_account(?)", [randomUUID()])
    ).rows[0].id;
    const bounds = {
      maxAttempts: 3,
      maxBudgetMicros: 100,
      maxQualityEscalations: 1,
      maxAccountDailyMicros: 1000,
      maxInstallationDailyMicros: 10000,
      deadlineMs: 30000,
    };
    const manifest = generationRoutingManifestSchema.parse({
      revision: "command-fixture",
      limits: bounds,
      qualifications: [],
    });
    const limits = {
      ...bounds,
      snapshot: { policy: manifest.policy, manifest },
    };
    const ledger = new RoutingLedger(api);
    assert.equal(typeof ledger.openInTransaction, "function");
    const command = randomUUID();
    await assert.rejects(
      tenant(api, accountId, async (trx) => {
        await ledger.openInTransaction(trx, accountId, command, limits);
        await trx("background_tasks").insert({
          id: command,
          accountId,
          kind: "import",
          dedupeKey: command,
          payload: JSON.stringify({ commandId: command }),
        });
        throw new Error("rollback fixture acceptance");
      }),
      /rollback fixture acceptance/,
    );
    assert.equal(
      (await owner("routing_operations").where({ accountId })).length,
      0,
    );
    assert.equal(
      await owner("background_tasks").where({ id: command }).first(),
      undefined,
    );
    await tenant(api, accountId, async (trx) => {
      await ledger.openInTransaction(trx, accountId, command, limits);
      await trx("background_tasks").insert({
        id: command,
        accountId,
        kind: "import",
        dedupeKey: command,
        payload: JSON.stringify({ commandId: command }),
      });
    });
    assert.equal(
      (await owner("routing_operations").where({ accountId })).length,
      1,
    );
    assert(await owner("background_tasks").where({ id: command }).first());
    await assert.rejects(
      tenant(api, otherId, (trx) =>
        ledger.openInTransaction(trx, accountId, randomUUID(), limits),
      ),
    );
    assert.equal(
      (await owner("routing_operations").where({ accountId })).length,
      1,
    );
  } finally {
    await Promise.all([owner.destroy(), api.destroy()]);
    await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
    await authority.destroy();
  }
});
