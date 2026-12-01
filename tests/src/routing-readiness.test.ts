import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  createDatabase,
  migrationSource,
  probeDatabase,
  type Knex,
} from "@lib/database";

async function fixture(
  run: (owner: Knex, api: Knex, worker: Knex) => Promise<void>,
) {
  const source = process.env.TEST_MIGRATION_DATABASE_URL!;
  assert(new URL(source).pathname.endsWith("_test"));
  const authority = createDatabase(source);
  const name = `grove_routing_readiness_${randomUUID().replaceAll("-", "")}_test`;
  const target = (input: string) => {
    const url = new URL(input);
    url.pathname = `/${name}`;
    return url.href;
  };
  await authority.raw("CREATE DATABASE ??", [name]);
  const owner = createDatabase(target(source));
  const api = createDatabase(target(process.env.TEST_DATABASE_URL!));
  const worker = createDatabase(target(process.env.TEST_WORKER_DATABASE_URL!));
  try {
    await run(owner, api, worker);
  } finally {
    await Promise.all([owner.destroy(), api.destroy(), worker.destroy()]);
    await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
    await authority.destroy();
  }
}

test("runtime readiness refuses the earlier routing ledger until checkpoint and revocation migration is applied", async () => {
  await fixture(async (owner, api, worker) => {
    const migrations = await migrationSource.getMigrations([]);
    await owner.migrate.latest({
      migrationSource: {
        ...migrationSource,
        getMigrations: async () =>
          migrations.filter((m) => m.name <= "20261130_055_routing_ledger"),
      },
    });
    for (const db of [api, worker]) await assert.rejects(probeDatabase(db));
    await owner.migrate.latest({
      migrationSource: {
        ...migrationSource,
        getMigrations: async () =>
          migrations.filter((m) => m.name <= "20261130_056_routing_stages"),
      },
    });
    for (const db of [api, worker])
      await assert.rejects(probeDatabase(db), /operation_kind/);
    await owner.migrate.latest({ migrationSource });
    const control = await owner("routing_control").first();
    for (const db of [api, worker])
      await db.transaction(async (trx) => {
        await trx.raw("SET TRANSACTION READ ONLY");
        await probeDatabase(trx);
      });
    assert.deepEqual(await owner("routing_control").first(), control);
    assert.equal((await owner("routing_operations")).length, 0);
    assert.equal((await owner("routing_attempts")).length, 0);
  });
});

test("readiness checks routing function grants without invoking admission, cleanup or provider effects", async () => {
  await fixture(async (owner, api, worker) => {
    await owner.migrate.latest();
    await owner.raw(
      "REVOKE EXECUTE ON FUNCTION grove_routing_cleanup(boolean) FROM grove_worker",
    );
    await assert.rejects(probeDatabase(worker), /routing.*grant/i);
    await probeDatabase(api);
    await owner.raw(
      "GRANT EXECUTE ON FUNCTION grove_routing_cleanup(boolean) TO grove_worker",
    );
    await owner.raw(
      "REVOKE EXECUTE ON FUNCTION grove_routing_reserve(text,jsonb) FROM grove_runtime",
    );
    await assert.rejects(probeDatabase(api), /routing.*grant/i);
    await probeDatabase(worker);
    assert.equal((await owner("routing_attempts")).length, 0);
  });
});

test("import suggestion migration preserves retained lifecycle work and its narrow dispatch fence", async () => {
  await fixture(async (owner) => {
    const migrations = await migrationSource.getMigrations([]);
    await owner.migrate.latest({
      migrationSource: {
        ...migrationSource,
        getMigrations: async () =>
          migrations.filter((m) => m.name < "20261201_058"),
      },
    });
    const [account] = await owner("accounts")
      .insert({ clerkSubject: `user_${randomUUID()}` })
      .returning("id");
    const id = randomUUID();
    await owner("background_tasks").insert({
      id,
      accountId: account.id,
      kind: "billing_reconcile",
      dedupeKey: id,
    });
    const before = await owner.raw(
      "SELECT pg_get_functiondef('grove_task_allowed(background_tasks)'::regprocedure) AS definition",
    );
    await owner.migrate.latest();
    assert.equal(
      (await owner("background_tasks").where({ id }).first()).kind,
      "billing_reconcile",
    );
    const after = await owner.raw(
      "SELECT pg_get_functiondef('grove_task_allowed(background_tasks)'::regprocedure) AS definition",
    );
    assert.equal(after.rows[0].definition, before.rows[0].definition);
    const allowed = await owner.raw(
      "SELECT grove_task_allowed(t) AS allowed FROM background_tasks t WHERE id=?",
      [id],
    );
    assert.equal(allowed.rows[0].allowed, false);
    const suggestion = randomUUID();
    await owner("background_tasks").insert({
      id: suggestion,
      accountId: account.id,
      kind: "import_suggestion",
      dedupeKey: suggestion,
    });
    assert.equal(
      (await owner("background_tasks").where({ id: suggestion }).first()).lane,
      "enrichment",
    );
    await assert.rejects(
      owner("background_tasks").insert({
        id: randomUUID(),
        accountId: account.id,
        kind: "unknown_task",
        dedupeKey: randomUUID(),
      }),
      /background_tasks_kind_check/,
    );
  });
});

test("worker session revocation checks cannot be shadowed by temporary relations", async () => {
  await fixture(async (owner, _api, worker) => {
    await owner.migrate.latest();
    const id = randomUUID();
    await owner("session_revocations").insert({ id });
    await worker.transaction(async (trx) => {
      await trx.raw(
        "CREATE TEMP TABLE session_revocations (id text) ON COMMIT DROP",
      );
      assert.equal(
        (await trx.raw("SELECT grove_session_revoked(?) AS revoked", [id]))
          .rows[0].revoked,
        true,
      );
    });
  });
});
