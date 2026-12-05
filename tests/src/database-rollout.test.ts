import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import {
  createDatabase,
  migrationSource,
  probeDatabase,
  tenant,
  type Knex,
} from "@lib/database";
import { migrations } from "../../lib/database/src/migrations.ts";
import {
  rolloutMigrations,
  checkMigrationReadiness,
  type RolloutDependencies,
} from "../../scripts/release/database-rollout.mjs";

// Keep historical lock/rollback coverage as well as current-registry coverage.
const reviewed = migrations.filter(
  (migration) => migration.name <= "20261129_053_browser_proofing_consent",
);
const baseline = reviewed.slice(
  0,
  reviewed.findIndex((m) => m.name === "20261127_049_note_capacity"),
);
const pending = reviewed
  .slice(baseline.length)
  .map((migration) => migration.name);

// Historical batch verification is intentionally not current-source readiness.
async function probeReviewedBatch(db: Knex) {
  await db.raw(
    "SELECT source_from,source_to FROM memory_embedding_chunks LIMIT 0",
  );
  await db.raw("SELECT note_order_version FROM accounts LIMIT 0");
  await db.raw(
    "SELECT account_id,scope,memory_id,rank FROM note_order_positions LIMIT 0",
  );
  await db.raw(
    "SELECT scope,version,generation,automatic,revoked_at FROM proofing_consents LIMIT 0",
  );
  await assert.rejects(probeDatabase(db), { code: "42P01" });
}

async function fixture(
  run: (f: {
    owner: Knex;
    runtime: Knex;
    worker: Knex;
    env: Record<string, string>;
    dependencies: RolloutDependencies;
  }) => Promise<void>,
  registered = reviewed,
  retained = baseline,
) {
  const url = process.env.TEST_MIGRATION_DATABASE_URL!;
  assert(new URL(url).pathname.endsWith("_test"));
  const authority = createDatabase(url);
  const name = `grove_rollout_${randomUUID().replaceAll("-", "")}_test`;
  const target = (input: string, tls = false) => {
    const value = new URL(input);
    value.pathname = `/${name}`;
    if (tls) value.searchParams.set("sslmode", "verify-full");
    return value.href;
  };
  await authority.raw("CREATE DATABASE ??", [name]);
  const owner = createDatabase(target(url));
  const runtime = createDatabase(target(process.env.TEST_DATABASE_URL!));
  const worker = createDatabase(target(process.env.TEST_WORKER_DATABASE_URL!));
  try {
    await owner.migrate.latest({
      migrationSource: {
        ...migrationSource,
        getMigrations: async () => retained,
      },
    });
    const env = {
      GITHUB_REPOSITORY: "miniaxolotl/grove",
      GITHUB_REF: "refs/heads/production",
      GITHUB_REF_PROTECTED: "true",
      GITHUB_SHA: "b".repeat(40),
      RELEASE_SOURCE_SHA: "a".repeat(40),
      RELEASE_TAG: "v1.11.39",
      GROVE_MIGRATION_DATABASE_URL: target(url, true),
      GROVE_API_DATABASE_URL: target(process.env.TEST_DATABASE_URL!, true),
      GROVE_WORKER_DATABASE_URL: target(
        process.env.TEST_WORKER_DATABASE_URL!,
        true,
      ),
    };
    const dependencies = {
      assertCurrent: () => {},
      assertSource: () => {},
      registry: registered,
      connect: (
        value: string,
        options: Parameters<typeof createDatabase>[1],
      ) => {
        const local = new URL(value);
        assert.equal(local.hostname, new URL(url).hostname);
        assert.equal(local.pathname, `/${name}`);
        // This explicitly owned loopback fixture has no TLS. The production
        // connection is never given this adapter; its TLS checks remain mandatory.
        local.search = "";
        const db = createDatabase(local.href, { ...options, ssl: false });
        db.client.config.migrations = {
          migrationSource: {
            ...migrationSource,
            getMigrations: async () => registered,
          },
        };
        return db;
      },
    };
    await run({ owner, runtime, worker, env, dependencies });
  } finally {
    await Promise.all([owner.destroy(), runtime.destroy(), worker.destroy()]);
    await authority.raw("DROP DATABASE ??", [name]);
    await authority.destroy();
  }
}

test("automatic 048→053 preserves populated authored rows, consents, history, counters and scoped runtime grants; replay is a no-op", async () => {
  await fixture(async ({ owner, runtime, worker, env, dependencies }) => {
    const accountId = randomUUID(),
      otherId = randomUUID(),
      noteId = randomUUID();
    await owner("accounts").insert([
      { id: accountId, clerkSubject: `rollout_${accountId}` },
      { id: otherId, clerkSubject: `rollout_${otherId}` },
    ]);
    await owner("memories").insert({
      id: noteId,
      accountId,
      content: "Retained private note",
      kind: "fact",
      source: { agent: "api" },
    });
    await owner("memory_revisions").insert({
      accountId,
      memoryId: noteId,
      version: 1,
      content: "Retained private note",
      source: { agent: "api" },
    });
    await owner("action_usage").insert({
      accountId,
      metric: "ask",
      operation: randomUUID(),
      period: "2026-11-27",
      status: "completed",
      worked: true,
      units: 5,
      leaseId: randomUUID(),
      leaseUntil: new Date("2026-11-27T00:00:00Z"),
    });
    await owner("proofing_consents").insert({
      accountId,
      scope: "grove-note-editor",
      version: 1,
      generation: randomUUID(),
      automatic: true,
    });
    const before = {
      notes: await owner("memories").select("*"),
      revisions: await owner("memory_revisions").select("*"),
      accounts: await owner("accounts").orderBy("id"),
      usage: await owner("action_usage").select("*"),
      history: await owner("knex_migrations").orderBy("id"),
      consents: await owner("proofing_consents").select(),
    };
    await assert.rejects(probeDatabase(runtime), { code: "42P01" });
    const result = await rolloutMigrations(env, dependencies);
    assert.deepEqual(result.applied, pending);
    assert.deepEqual(await owner("memories"), before.notes);
    assert.deepEqual(await owner("memory_revisions"), before.revisions);
    assert.deepEqual(await owner("action_usage"), before.usage);
    assert.deepEqual(await owner("proofing_consents"), before.consents);
    assert.equal(
      (
        await tenant(runtime, otherId, (trx) =>
          trx("proofing_consents").select(),
        )
      ).length,
      0,
    );
    const accounts = await owner("accounts").orderBy("id");
    for (let i = 0; i < accounts.length; i++) {
      const { noteOrderVersion, ...retained } = accounts[i];
      assert.equal(Number(noteOrderVersion), 0);
      assert.deepEqual(retained, before.accounts[i]);
    }
    assert.deepEqual(
      (await owner("knex_migrations").orderBy("id")).slice(0, baseline.length),
      before.history,
    );
    await probeReviewedBatch(runtime);
    await probeReviewedBatch(worker);
    assert.equal(
      (await tenant(runtime, otherId, (trx) => trx("memories"))).length,
      0,
    );
    assert.equal(
      (await tenant(runtime, accountId, (trx) => trx("memories"))).length,
      1,
    );
    await assert.rejects(
      runtime.raw("CREATE TABLE public.runtime_owner_denied(id integer)"),
      { code: "42501" },
    );
    const history = await owner("knex_migrations").orderBy("id");
    assert.equal(
      (await rolloutMigrations(env, dependencies)).status,
      "unchanged",
    );
    assert.deepEqual(await owner("knex_migrations").orderBy("id"), history);
  });
});

for (const retained of [baseline, reviewed]) {
  test(`CI/CD upgrades populated ${retained.length}→current with ready runtimes and no provider activation`, async () => {
    await fixture(
      async ({ owner, runtime, worker, env, dependencies }) => {
        const accountId = randomUUID(),
          noteId = randomUUID();
        await owner("accounts").insert({
          id: accountId,
          clerkSubject: `current_rollout_${accountId}`,
          readAloudVoiceId: "willow",
        });
        await owner("memories").insert({
          id: noteId,
          accountId,
          kind: "fact",
          content: "Retained authored note",
          source: { agent: "api" },
        });
        await owner("memory_revisions").insert({
          accountId,
          memoryId: noteId,
          version: 1,
          content: "Retained authored note",
          source: { agent: "api" },
        });
        const notes = await owner("memories");
        const revisions = await owner("memory_revisions");
        const connectionId = randomUUID();
        await owner("connections").insert({
          id: connectionId,
          accountId,
          name: "Retained extension",
          capabilities: ["memory:read"],
          writingEnabled: true,
        });
        const grant = {
          accountId,
          connectionId,
          policy: "retained-policy",
          profile: "retained",
          version: 3,
          accepted: true,
        };
        await owner("writing_consents").insert(grant);
        const requestId = randomUUID();
        await owner("writing_requests").insert({
          id: requestId,
          accountId,
          connectionId,
          sessionId: randomUUID(),
          tool: "rewrite",
          fingerprint: "retained",
          profile: grant.profile,
          consentVersion: grant.version,
          epoch: 1,
          status: "completed",
          resultCiphertext: "retained-ciphertext",
        });
        const request = await owner("writing_requests")
          .where({ id: requestId })
          .first();
        const completed = {
          id: randomUUID(),
          accountId,
          kind: "speech_synthesize",
          dedupeKey: randomUUID(),
          status: "succeeded",
          payload: JSON.stringify({ voiceId: "willow", profile: "retained" }),
          result: JSON.stringify({ key: "narration/retained.mp3", bytes: 203 }),
        };
        await owner("background_tasks").insert(completed);
        const audio = await owner("background_tasks")
          .where({ id: completed.id })
          .first();
        const history = await owner("knex_migrations").orderBy("id");
        const expected = migrations.slice(retained.length).map((m) => m.name);
        const readiness = await checkMigrationReadiness(env, dependencies);
        assert.equal(readiness.status, "ready");
        assert.deepEqual(readiness.pending, expected);
        assert.deepEqual(await owner("knex_migrations").orderBy("id"), history);
        assert.equal(await owner.schema.hasTable("routing_control"), false);
        const result = await rolloutMigrations(env, dependencies);
        assert.deepEqual(result.applied, expected);
        assert.deepEqual(await owner("memories"), notes);
        assert.deepEqual(await owner("memory_revisions"), revisions);
        assert.deepEqual(await owner("writing_consents"), [grant]);
        assert.deepEqual(
          await owner("writing_requests").where({ id: requestId }).first(),
          {
            ...request,
            webSessionId: null,
            webSessionExpiresAt: null,
          },
        );
        assert.deepEqual(
          (await owner("knex_migrations").orderBy("id")).slice(
            0,
            retained.length,
          ),
          history,
        );
        assert.deepEqual(
          await owner("background_tasks").where({ id: completed.id }).first(),
          audio,
        );
        assert.equal(
          (await owner("accounts").where({ id: accountId }).first())
            .readAloudVoiceId,
          "willow",
        );
        assert.equal((await owner("knex_migrations_lock").first()).isLocked, 0);
        assert.equal((await owner("routing_control").first()).enabled, false);
        await probeDatabase(runtime);
        await probeDatabase(worker);
        assert.equal(
          (await tenant(runtime, randomUUID(), (trx) => trx("memories")))
            .length,
          0,
        );
        assert.equal(
          (await rolloutMigrations(env, dependencies)).status,
          "unchanged",
        );
      },
      migrations,
      retained,
    );
  });
}

test("automatic rollout from the earliest retained baseline does not pre-lock tables created later in its pending batch", async () => {
  const earliest = migrations.slice(0, 1);
  await fixture(
    async ({ owner, runtime, worker, env, dependencies }) => {
      const accountId = randomUUID(),
        noteId = randomUUID();
      await owner("accounts").insert({
        id: accountId,
        clerkSubject: `earliest_${accountId}`,
      });
      await owner("memories").insert({
        id: noteId,
        accountId,
        kind: "fact",
        content: "Early retained note",
        source: { agent: "api" },
      });
      await owner("memory_revisions").insert({
        accountId,
        memoryId: noteId,
        version: 1,
        content: "Early retained note",
        source: { agent: "api" },
      });
      assert.equal(await owner.schema.hasTable("document_import_notes"), false);
      const history = await owner("knex_migrations").orderBy("id");
      assert.equal(
        (await checkMigrationReadiness(env, dependencies)).status,
        "ready",
      );
      const result = await rolloutMigrations(env, dependencies);
      assert.deepEqual(
        result.applied,
        migrations.slice(1).map((m) => m.name),
      );
      assert.deepEqual(
        (await owner("knex_migrations").orderBy("id")).slice(0, 1),
        history,
      );
      assert.equal(
        (await owner("memories").where({ id: noteId }).first()).content,
        "Early retained note",
      );
      await probeDatabase(runtime);
      await probeDatabase(worker);
      assert.equal(
        (await rolloutMigrations(env, dependencies)).status,
        "unchanged",
      );
    },
    migrations,
    earliest,
  );
});

test("a future registered migration without lock hints retries DDL contention only after all changes roll back", async () => {
  const next = {
    name: "20990101_999_future_pipeline_fixture",
    async up(trx: Knex) {
      await trx.raw("CREATE TABLE rollout_future_fixture(id integer)");
      await trx.raw(
        "ALTER TABLE accounts ADD COLUMN rollout_future_fixture boolean",
      );
    },
    async down(): Promise<never> {
      throw new Error("Forward only");
    },
  };
  await fixture(
    async ({ owner, worker, env, dependencies }) => {
      const history = await owner("knex_migrations").orderBy("id");
      assert.deepEqual(
        (await checkMigrationReadiness(env, dependencies)).pending,
        [next.name],
      );
      assert.equal(
        await owner.schema.hasTable("rollout_future_fixture"),
        false,
      );
      const writer = await worker.transaction();
      await writer.raw("LOCK TABLE accounts IN ROW EXCLUSIVE MODE");
      let released = false;
      const retries: string[] = [];
      try {
        const result = await rolloutMigrations(env, {
          ...dependencies,
          onRetry: ({ code }) => {
            retries.push(code);
          },
          wait: async () => {
            assert.equal(
              await owner.schema.hasTable("rollout_future_fixture"),
              false,
            );
            assert.deepEqual(
              await owner("knex_migrations").orderBy("id"),
              history,
            );
            assert.equal(
              (await owner("knex_migrations_lock").first()).isLocked,
              0,
            );
            await writer.rollback();
            released = true;
          },
        });
        assert.deepEqual(retries, ["55P03"]);
        assert.equal(result.attempts, 2);
        assert.deepEqual(result.applied, [next.name]);
        assert.equal(
          await owner.schema.hasColumn("accounts", "rollout_future_fixture"),
          true,
        );
        assert.equal(
          (await rolloutMigrations(env, dependencies)).status,
          "unchanged",
        );
      } finally {
        if (!released) await writer.rollback();
      }
    },
    [...migrations, next],
    migrations,
  );
});

test("DDL failure rolls back the entire pending batch and durable history before a safe retry", async () => {
  await fixture(async ({ owner, env, dependencies }) => {
    const failed = reviewed.map((migration) =>
      migration.name === pending[1]
        ? {
            ...migration,
            up: async (trx: Knex) => {
              await trx.raw("SELECT private_sensitive_column FROM accounts");
            },
          }
        : migration,
    );
    const connect: NonNullable<RolloutDependencies["connect"]> = (
      url,
      options,
    ) => {
      const db = dependencies.connect!(url, options);
      db.client.config.migrations = {
        migrationSource: {
          ...migrationSource,
          getMigrations: async () => failed,
        },
      };
      return db;
    };
    await assert.rejects(
      rolloutMigrations(env, { ...dependencies, connect, registry: failed }),
      (error: Error) => {
        assert.match(error.message, /42703/);
        assert.doesNotMatch(error.message, /private_sensitive_column|SELECT/);
        return true;
      },
    );
    assert.equal((await owner("knex_migrations")).length, baseline.length);
    assert.equal((await owner("knex_migrations_lock").first()).isLocked, 0);
    const constraint = await owner.raw(
      "SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conname='memories_content_check'",
    );
    assert.match(constraint.rows[0].definition, /6000/);
    assert.deepEqual(
      (await rolloutMigrations(env, dependencies)).applied,
      pending,
    );
  });
});

test("busy runtime and foreign-key parent tables yield before DDL, release partial locks and retry a fresh checked transaction", async () => {
  for (const table of [
    "accounts",
    "memories",
    "document_import_notes",
    "memory_revisions",
    "embedding_profiles",
    "proofing_consents",
  ]) {
    await fixture(async ({ owner, runtime, worker, env, dependencies }) => {
      const writer = await worker.transaction();
      let released = false;
      let waits = 0;
      try {
        await writer.raw("LOCK TABLE ?? IN ROW EXCLUSIVE MODE", [table]);
        const result = await rolloutMigrations(env, {
          ...dependencies,
          wait: async () => {
            waits++;
            assert.equal(
              (await owner("knex_migrations")).length,
              baseline.length,
            );
            // Backoff must be outside the rolled-back migration transaction:
            // the writer can now read memories even if admission locked it first.
            await writer.raw("SET LOCAL lock_timeout='500ms'");
            await writer.raw("SELECT id FROM public.memories LIMIT 0");
            await writer.rollback();
            released = true;
          },
        });
        assert.equal(waits, 1, table);
        assert.equal(result.attempts, 2);
        assert.deepEqual(result.applied, pending);
        await probeReviewedBatch(runtime);
        await probeReviewedBatch(worker);
        assert.equal((await owner("knex_migrations_lock").first()).isLocked, 0);
      } finally {
        if (!released) await writer.rollback();
      }
    });
  }
});

test("the first admission lock queues behind a short worker transaction instead of exhausting NOWAIT retries", async () => {
  await fixture(async ({ owner, runtime, worker, env, dependencies }) => {
    const writer = await worker.transaction();
    await writer.raw("LOCK TABLE accounts IN ROW SHARE MODE");
    let finished = false;
    let released = false;
    const outcome = rolloutMigrations(env, {
      ...dependencies,
      wait: async () => {},
    }).then(
      (result) => {
        finished = true;
        return { result, error: undefined };
      },
      (error: Error) => {
        finished = true;
        return { result: undefined, error };
      },
    );
    try {
      let queued = false;
      for (let poll = 0; poll < 100 && !finished; poll++) {
        const locks = await owner.raw(
          "SELECT 1 FROM pg_locks WHERE relation='public.accounts'::regclass AND mode='AccessExclusiveLock' AND NOT granted",
        );
        if (locks.rows.length) {
          queued = true;
          break;
        }
        await setTimeout(10);
      }
      assert.equal(
        queued,
        true,
        "admission must queue before its first table lock",
      );
      await writer.rollback();
      released = true;
      const { result, error } = await outcome;
      if (error) throw error;
      assert.equal(result!.attempts, 1);
      assert.deepEqual(result!.applied, pending);
      await probeReviewedBatch(runtime);
      await probeReviewedBatch(worker);
      assert.equal((await owner("knex_migrations_lock").first()).isLocked, 0);
    } finally {
      if (!released) await writer.rollback();
      await outcome;
    }
  });
});

test("a real PostgreSQL deadlock rolls back the batch before a bounded fresh-transaction retry", async () => {
  await fixture(async ({ owner, runtime, env, dependencies }) => {
    await owner.raw(
      "CREATE TABLE rollout_deadlock_a(id integer); CREATE TABLE rollout_deadlock_b(id integer)",
    );
    const writer = await owner.transaction();
    await writer.raw("LOCK TABLE rollout_deadlock_a IN ACCESS EXCLUSIVE MODE");
    let writerQuery: Promise<unknown> | undefined;
    let attempts = 0;
    let released = false;
    const retries: string[] = [];
    const registry = reviewed.map((migration) =>
      migration.name === pending[0]
        ? {
            ...migration,
            up: async (trx: Knex) => {
              if (++attempts === 1) {
                // Make this synthetic migration detect the cycle before the writer.
                await trx.raw("SET LOCAL deadlock_timeout='50ms'");
                await trx.raw(
                  "LOCK TABLE rollout_deadlock_b IN ACCESS EXCLUSIVE MODE",
                );
                writerQuery = writer
                  .raw("LOCK TABLE rollout_deadlock_b IN ACCESS EXCLUSIVE MODE")
                  .then(() => undefined);
                await trx.raw(
                  "LOCK TABLE rollout_deadlock_a IN ACCESS EXCLUSIVE MODE",
                );
              }
              await migration.up(trx);
            },
          }
        : migration,
    );
    const connect: NonNullable<RolloutDependencies["connect"]> = (
      url,
      options,
    ) => {
      const db = dependencies.connect!(url, options);
      db.client.config.migrations = {
        migrationSource: {
          ...migrationSource,
          getMigrations: async () => registry,
        },
      };
      return db;
    };
    try {
      const result = await rolloutMigrations(env, {
        ...dependencies,
        connect,
        registry,
        onRetry: ({ code }) => {
          retries.push(code);
        },
        wait: async () => {
          await writerQuery;
          assert.equal(
            (await owner("knex_migrations")).length,
            baseline.length,
          );
          await writer.rollback();
          released = true;
        },
      });
      assert.deepEqual(retries, ["40P01"]);
      assert.equal(result.attempts, 2);
      assert.equal(attempts, 2);
      assert.deepEqual(result.applied, pending);
      await probeReviewedBatch(runtime);
      assert.equal(
        (await rolloutMigrations(env, dependencies)).status,
        "unchanged",
      );
    } finally {
      if (!released) await writer.rollback();
      await writerQuery?.catch(() => {});
    }
  });
});

test("persistent admission contention leaves no schema/history changes and an unchanged schema never takes DDL locks", async () => {
  await fixture(async ({ owner, env, dependencies }) => {
    const writer = await owner.transaction();
    let waits = 0;
    try {
      await writer.raw("LOCK TABLE accounts IN ROW EXCLUSIVE MODE");
      await assert.rejects(
        rolloutMigrations(env, {
          ...dependencies,
          wait: async () => {
            waits++;
            await writer.raw("SET LOCAL lock_timeout='500ms'");
            await writer.raw("SELECT id FROM memories LIMIT 0");
          },
        }),
        /migration table lock admission \(55P03\).*4 attempts/,
      );
      assert.equal(waits, 3);
      assert.equal((await owner("knex_migrations")).length, baseline.length);
      assert.equal((await owner("knex_migrations_lock").first()).isLocked, 0);
      const schema = await owner.raw(
        "SELECT to_regclass('public.memory_embedding_chunks') AS chunks, EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='public.accounts'::regclass AND attname='note_order_version') AS ordered",
      );
      assert.equal(schema.rows[0].chunks, null);
      assert.equal(schema.rows[0].ordered, false);
    } finally {
      await writer.rollback();
    }
    await rolloutMigrations(env, dependencies);
    await owner.transaction(async (busy) => {
      await busy.raw("LOCK TABLE accounts IN ROW EXCLUSIVE MODE");
      const result = await rolloutMigrations(env, dependencies);
      assert.equal(result.status, "unchanged");
      assert.equal(result.attempts, 1);
    });
  });
});

test("concurrent rollout and retained Knex locks reject execution without clearing another owner's lock", async () => {
  await fixture(async ({ owner, env, dependencies }) => {
    await owner.transaction(async (trx) => {
      await trx.raw(
        "SELECT pg_advisory_xact_lock(hashtextextended('grove-production-migrations', 0))",
      );
      await assert.rejects(
        rolloutMigrations(env, dependencies),
        /bounded migration lock/,
      );
    });
    await owner("knex_migrations_lock").update({ isLocked: 1 });
    await assert.rejects(
      checkMigrationReadiness(env, dependencies),
      /retained Knex lock/,
    );
    await assert.rejects(rolloutMigrations(env, dependencies), /Knex lock/);
    assert.equal((await owner("knex_migrations_lock").first()).isLocked, 1);
    assert.equal((await owner("knex_migrations")).length, baseline.length);
  });
});

test("lost commit acknowledgement reconciles from retained history without replaying forward DDL", async () => {
  await fixture(async ({ env, dependencies }) => {
    const connect: NonNullable<RolloutDependencies["connect"]> = (
      url,
      options,
    ) => {
      const db = dependencies.connect!(url, options);
      const transaction = db.transaction.bind(db);
      const lostAcknowledgement = async (
        run: (trx: Knex.Transaction) => Promise<unknown>,
      ) => {
        await transaction(run);
        throw Object.assign(new Error("uncertain private connection"), {
          code: "ECONNRESET",
        });
      };
      return new Proxy(db, {
        get: (target, property, receiver) =>
          property === "transaction"
            ? lostAcknowledgement
            : Reflect.get(target, property, receiver),
      });
    };
    await assert.rejects(
      rolloutMigrations(env, { ...dependencies, connect }),
      /ECONNRESET/,
    );
    const reconciled = await rolloutMigrations(env, dependencies);
    assert.equal(reconciled.status, "unchanged");
    assert.deepEqual(reconciled.applied, []);
  });
});

test("Knex's real rollback timeout must not turn its original retryable SQL error into another migration attempt", async () => {
  let attempts = 0;
  const next = {
    name: "20990102_999_rollback_ack_fixture",
    async up(trx: Knex) {
      attempts++;
      await trx.raw("CREATE TABLE rollout_rollback_ack_fixture(id integer)");
      throw Object.assign(new Error("private migration failure"), {
        code: "55P03",
      });
    },
    async down(): Promise<never> {
      throw new Error("Forward only");
    },
  };
  await fixture(
    async ({ owner, env, dependencies }) => {
      const history = await owner("knex_migrations").orderBy("id");
      const releaseResponses: (() => void)[] = [];
      const connect: NonNullable<RolloutDependencies["connect"]> = (
        url,
        options,
      ) => {
        const db = dependencies.connect!(url, options);
        const transaction = db.transaction.bind(db);
        const holdRollbackResponse = (
          run: (trx: Knex.Transaction) => Promise<unknown>,
        ) =>
          transaction(async (trx) => {
            const query = trx.client.query;
            trx.client.query = async function (
              connection: unknown,
              statement: unknown,
            ) {
              const response = await query.call(this, connection, statement);
              if (statement === "ROLLBACK")
                await new Promise<void>((resolve) => {
                  releaseResponses.push(resolve);
                });
              return response;
            };
            return run(trx);
          });
        return new Proxy(db, {
          get: (target, property, receiver) => {
            if (property === "transaction") return holdRollbackResponse;
            if (property === "destroy")
              return async () => {
                for (const release of releaseResponses) release();
                await db.destroy();
              };
            return Reflect.get(target, property, receiver);
          },
        });
      };
      await assert.rejects(
        rolloutMigrations(env, {
          ...dependencies,
          connect,
          wait: async () => {
            throw new Error("Unacknowledged rollback must not retry");
          },
        }),
        /migration rollback acknowledgement \(55P03\).*1 attempts/,
      );
      assert.equal(attempts, 1);
      assert.equal(releaseResponses.length, 1);
      assert.equal(
        await owner.schema.hasTable("rollout_rollback_ack_fixture"),
        false,
      );
      assert.deepEqual(await owner("knex_migrations").orderBy("id"), history);
      assert.equal((await owner("knex_migrations_lock").first()).isLocked, 0);
    },
    [...migrations, next],
    migrations,
  );
});
