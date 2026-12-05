import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import console from "node:console";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { performance } from "node:perf_hooks";
import { setTimeout } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { assertCurrentRef } from "../ci/current-ref.mjs";
import {
  databaseTarget,
  runtimeTargets,
  targetFingerprint,
  safeDatabaseCode,
} from "./database-target.mjs";
import { migrationLocks, migrationPlan } from "./migration-policy.mjs";

function assertSource(env) {
  const git = (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  assert.equal(git("rev-parse", "HEAD"), env.RELEASE_SOURCE_SHA);
  assert.equal(
    git("rev-parse", `${env.RELEASE_TAG}^{commit}`),
    env.RELEASE_SOURCE_SHA,
  );
  assert.equal(git("status", "--porcelain", "--untracked-files=no"), "");
}

async function runMigrations(env, dependencies, checkOnly) {
  let phase = "protected release identity";
  let db;
  let result;
  let failure;
  let attempts = 0;
  let code = "unavailable";
  try {
    assert.equal(env.GITHUB_REPOSITORY, "miniaxolotl/grove");
    assert.equal(env.GITHUB_REF, "refs/heads/production");
    assert.equal(env.GITHUB_REF_PROTECTED, "true");
    assert.match(env.GITHUB_SHA ?? "", /^[a-f0-9]{40}$/);
    assert.match(env.RELEASE_SOURCE_SHA ?? "", /^[a-f0-9]{40}$/);
    assert.match(env.RELEASE_TAG ?? "", /^v\d+\.\d+\.\d+$/);
    const fence =
      dependencies.assertCurrent ??
      (() =>
        assertCurrentRef({
          repository: env.GITHUB_REPOSITORY,
          ref: env.GITHUB_REF,
          sha: env.GITHUB_SHA,
          protected: env.GITHUB_REF_PROTECTED,
        }));
    await fence();
    await (dependencies.assertSource ?? assertSource)(env);

    phase = "owner/runtime target configuration";
    const { api } = runtimeTargets(env);
    const owner = databaseTarget(env.GROVE_MIGRATION_DATABASE_URL);
    assert(
      !["grove_api", "grove_jobs", "grove_runtime", "grove_worker"].includes(
        decodeURIComponent(owner.username),
      ),
    );
    assert.equal(targetFingerprint(owner), targetFingerprint(api));
    const defaults = dependencies.connect
      ? dependencies
      : await import("@lib/database");
    const connect = dependencies.connect ?? defaults.createDatabase;
    const registry =
      dependencies.registry ?? (await defaults.migrationSource.getMigrations());

    const now = dependencies.now ?? (() => performance.now());
    const deadline = now() + 600_000;
    const wait = dependencies.wait ?? setTimeout;
    const quiet = () => {};
    for (let nextAttempt = 1; nextAttempt <= 4; nextAttempt++) {
      phase = "migration retry deadline";
      assert(now() < deadline);
      // Source/network freshness is checked outside SQL transactions on every try.
      if (nextAttempt > 1) {
        phase = "protected release identity";
        await (dependencies.assertSource ?? assertSource)(env);
      }
      phase = "current production fence";
      await fence();
      phase = "database connection";
      db ??= connect(owner.href, {
        ssl: true,
        max: 1,
        acquireTimeoutMs: 10000,
        statementTimeoutMs: 120000,
        // Knex's migration warnings otherwise include SQL, bound data and raw errors.
        log: { warn: quiet, error: quiet, debug: quiet, deprecate: quiet },
      });
      attempts = nextAttempt;
      let rollbackAcknowledged = false;
      try {
        result = await db.transaction(async (trx) => {
          // Knex's transaction promise may reject with the original SQL error
          // after its rollback timeout, without a rollback response. Its public
          // query-response event does not cover transaction-control statements.
          // Observe the underlying query promise, without logging SQL or values.
          const query = trx.client.query;
          trx.client.query = async function (connection, statement) {
            const response = await query.call(this, connection, statement);
            if (statement === "ROLLBACK") rollbackAcknowledged = true;
            return response;
          };
          if (checkOnly) await trx.raw("SET TRANSACTION READ ONLY");
          phase = "migration retry deadline";
          const remaining = Math.floor(deadline - now());
          assert(remaining > 0);
          phase = "bounded migration lock";
          await trx.raw(
            `SET LOCAL lock_timeout = '${Math.min(5000, remaining)}ms'`,
          );
          await trx.raw(
            `SET LOCAL statement_timeout = '${Math.min(120000, remaining)}ms'`,
          );
          await trx.raw(
            "SET LOCAL idle_in_transaction_session_timeout = '30s'",
          );
          await trx.raw(`SET LOCAL transaction_timeout = '${remaining}ms'`);
          await trx.raw("SET LOCAL search_path TO public, pg_catalog");
          if (!checkOnly) {
            const lock = await trx.raw(
              "SELECT pg_try_advisory_xact_lock(hashtextextended('grove-production-migrations', 0)) AS acquired",
            );
            assert.equal(lock.rows[0]?.acquired, true);
          }

          phase = "migration owner authorization";
          const identity =
            await trx.raw(`SELECT current_user AS username, current_database() AS database,
        pg_get_userbyid(c.relowner) AS owner,
        EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='memories' AND tableowner=current_user) AS owns_memories
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public' AND c.relname='knex_migrations' AND c.relkind='r'`);
          assert.equal(
            identity.rows[0]?.username,
            decodeURIComponent(owner.username),
          );
          assert.equal(identity.rows[0]?.owner, identity.rows[0]?.username);
          assert.equal(
            identity.rows[0]?.database,
            decodeURIComponent(owner.pathname.slice(1)),
          );
          assert.equal(identity.rows[0]?.owns_memories, true);

          phase = "retained Knex lock";
          // Coordinate with ordinary owner migrations too; never force-clear a lock.
          const knexLock = await trx.raw(
            `SELECT is_locked FROM public.knex_migrations_lock${checkOnly ? "" : " FOR UPDATE"}`,
          );
          assert.equal(knexLock.rows.length, 1);
          assert.equal(knexLock.rows[0].is_locked, 0);
          phase = "retained migration history and transaction policy";
          const history = await trx.raw(
            "SELECT name FROM public.knex_migrations ORDER BY id",
          );
          const plan = migrationPlan(
            registry,
            history.rows.map((row) => row.name),
          );
          const receipt = {
            sourceSha: env.RELEASE_SOURCE_SHA,
            tag: env.RELEASE_TAG,
            status: "unchanged",
            applied: [],
            attempts,
          };
          if (checkOnly)
            return { ...receipt, status: "ready", pending: plan.pending };
          if (!plan.pending.length) return receipt;

          phase = "migration table lock admission";
          let lockedTables = 0;
          for (const { table, mode } of migrationLocks(plan.pending)) {
            // Older retained baselines may create a hinted relation in this batch.
            // PostgreSQL acquires its locks when that forward DDL executes.
            const relation = await trx.raw(
              "SELECT to_regclass(?) IS NOT NULL AS present",
              [`public.${table}`],
            );
            if (!relation.rows[0]?.present) continue;
            // Queue once under lock_timeout before holding any application table
            // lock, so overlapping short writers cannot starve every NOWAIT try.
            // Later locks never wait while a partial DDL lock set is held.
            // All names/modes come from source lock hints, never environment input.
            await trx.raw(
              `LOCK TABLE public.${table} IN ${mode} MODE${lockedTables === 0 ? "" : " NOWAIT"}`,
            );
            lockedTables++;
          }
          phase = "transactional forward migrations";
          const [, applied] = await trx.migrate.latest();
          assert.deepEqual(applied, plan.pending);
          const after = await trx.raw(
            "SELECT name FROM public.knex_migrations ORDER BY id",
          );
          assert.deepEqual(
            after.rows.map((row) => row.name),
            registry.map((migration) => migration.name),
          );
          return { ...receipt, status: "completed", applied };
        });
        break;
      } catch (error) {
        const code = safeDatabaseCode(error);
        const retryable =
          (phase === "migration table lock admission" && code === "55P03") ||
          (phase === "transactional forward migrations" &&
            ["40P01", "55P03"].includes(code));
        if (!retryable) throw error;
        if (!rollbackAcknowledged) {
          phase = "migration rollback acknowledgement";
          throw error;
        }
        if (attempts === 4) throw error;
        // Do not retry unacknowledged rollbacks, connection errors or commits.
        const delayMs =
          1000 * 2 ** (attempts - 1) + Math.floor(Math.random() * 251);
        if (now() + delayMs >= deadline) {
          phase = "migration retry deadline";
          throw error;
        }
        dependencies.onRetry?.({
          attempt: attempts,
          nextAttempt: attempts + 1,
          code,
          stage: phase,
          delayMs,
        });
        phase = "migration retry backoff";
        await wait(delayMs);
      }
    }
    phase = "owner connection cleanup";
  } catch (error) {
    code = safeDatabaseCode(error);
    // Do not retain the raw cause: driver/Knex errors can contain private SQL.
    failure = new Error(
      `Production migration rollout stopped at ${phase} (${safeDatabaseCode(error)}) after ${attempts} attempts. Review the schema rollout procedure before retrying; do not unlock or reverse migrations automatically.`,
    );
  } finally {
    if (db) {
      try {
        await db.destroy();
      } catch {
        failure ??= new Error(
          "Production migration owner connection cleanup failed; inspect committed history before retrying",
        );
      }
    }
  }
  if (failure) {
    failure.receipt = {
      sourceSha: /^[a-f0-9]{40}$/.test(env.RELEASE_SOURCE_SHA ?? "")
        ? env.RELEASE_SOURCE_SHA
        : null,
      tag:
        (env.RELEASE_TAG?.length ?? Infinity) <= 64 &&
        /^v\d+\.\d+\.\d+$/.test(env.RELEASE_TAG ?? "")
          ? env.RELEASE_TAG
          : null,
      status: "unverified",
      phase,
      code,
      attempts,
    };
    throw failure;
  }
  return result;
}

export function rolloutMigrations(env, dependencies = {}) {
  return runMigrations(env, dependencies, false);
}

export function checkMigrationReadiness(env, dependencies = {}) {
  return runMigrations(env, dependencies, true);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const args = process.argv.slice(2);
  const checkOnly = args.length === 1 && args[0] === "--check";
  if (args.length && !checkOnly) {
    console.error("Use --check for a read-only migration readiness check");
    process.exit(1);
  }
  const run = checkOnly ? checkMigrationReadiness : rolloutMigrations;
  const receiptPath = checkOnly
    ? "migration-readiness.json"
    : "migration-rollout.json";
  run(process.env, {
    onRetry: ({ nextAttempt, code, delayMs }) => {
      console.warn(
        `Database busy (${code}); locks released. Retrying migrations (${nextAttempt}/4) in ${delayMs}ms.`,
      );
    },
  })
    .then((receipt) => {
      writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, {
        mode: 0o600,
      });
      console.log(JSON.stringify(receipt));
    })
    .catch((error) => {
      if (error.receipt)
        writeFileSync(
          receiptPath,
          `${JSON.stringify(error.receipt, null, 2)}\n`,
          { mode: 0o600 },
        );
      console.error(error.message);
      process.exitCode = 1;
    });
}
