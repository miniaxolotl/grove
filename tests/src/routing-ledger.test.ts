import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createDatabase, tenant, type Knex } from "@lib/database";
import * as memory from "@lib/memory";
import {
  generationRoutingManifestSchema,
  routingOperationLimitsSchema,
} from "@lib/shared/models";

const ownerUrl = process.env.TEST_MIGRATION_DATABASE_URL!;
assert(ownerUrl && new URL(ownerUrl).pathname.endsWith("_test"));
const authority = createDatabase(ownerUrl);
const name = `grove_routes_${randomUUID().replaceAll("-", "")}_test`;
let db: Knex, worker: Knex, owner: Knex;
before(async () => {
  await authority.raw("CREATE DATABASE ??", [name]);
  const target = (input: string) => {
    const uri = new URL(input);
    uri.pathname = `/${name}`;
    return uri.href;
  };
  owner = createDatabase(target(ownerUrl));
  await owner.migrate.latest();
  await owner("routing_control").update({
    enabled: true,
    dailyMicros: 100000,
    accountDailyMicros: 1000,
    providerKeys: JSON.stringify({
      deepinfra: "a".repeat(64),
      minimax: "c".repeat(64),
    }),
  });
  db = createDatabase(target(process.env.TEST_DATABASE_URL!));
  worker = createDatabase(target(process.env.TEST_WORKER_DATABASE_URL!));
});
after(async () => {
  await Promise.all([db?.destroy(), worker?.destroy(), owner?.destroy()]);
  await authority.raw("DROP DATABASE ?? WITH (FORCE)", [name]);
  await authority.destroy();
});
const bounds = {
  maxAttempts: 3,
  maxBudgetMicros: 100,
  deadlineMs: 30000,
  maxAccountDailyMicros: 1000,
  maxInstallationDailyMicros: 100000,
  maxQualityEscalations: 1,
};
const manifest = generationRoutingManifestSchema.parse({
  revision: "fixture-v1",
  limits: bounds,
  qualifications: [],
});
const limits = { ...bounds, snapshot: { policy: manifest.policy, manifest } };
const attempt = {
  stage: "ask_planner" as const,
  complexity: "simple" as const,
  candidate: "llama-3.1-8b" as const,
  providerKey: "a".repeat(64),
  manifestKey: "a".repeat(64),
  effort: "omit" as const,
  requestedEffort: "omit" as const,
  reservedInputTokens: 1000,
  maxOutputTokens: 4096,
  reserveMicros: 40,
  quality: false,
  inputHash: "b".repeat(64),
  reason: "primary" as const,
};
async function fixture() {
  await owner("routing_control").update({ manifestKey: "a".repeat(64) });
  assert.equal(
    typeof memory.RoutingLedger,
    "function",
    "provide durable routed admission",
  );
  await owner("routing_control").update({
    providerKeys: JSON.stringify({
      deepinfra: "a".repeat(64),
      minimax: "c".repeat(64),
    }),
  });
  const accountId = (
    await db.raw("SELECT * FROM grove_account(?)", [randomUUID()])
  ).rows[0].id as string;
  const ledger = new memory.RoutingLedger(db),
    replica = new memory.RoutingLedger(worker);
  const operation = randomUUID();
  await ledger.open(accountId, operation, limits);
  return { accountId, operation, ledger, replica };
}

test("operation limits and policy are pinned, not reset by a retry or another replica", async () => {
  const f = await fixture();
  const opened = await f.replica.open(f.accountId, f.operation, {
    ...limits,
    maxAttempts: 4,
    maxBudgetMicros: 999,
    snapshot: {
      ...limits.snapshot,
      policy: { ...manifest.policy, revision: 2 },
    },
  });
  assert.equal(opened.maxBudgetMicros, 100);
  assert.equal(opened.maxAttempts, 3);
  assert.deepEqual(opened.snapshot, limits.snapshot);
});

test("extended worker limits require explicit task bounds and cannot enlarge interactive admission", async () => {
  const f = await fixture();
  const workerBounds = {
    ...bounds,
    maxAttempts: 8,
    deadlineMs: 600000,
    maxBudgetMicros: 500,
  };
  const workerManifest = generationRoutingManifestSchema.parse({
    ...manifest,
    workerLimits: { notebook_summary: workerBounds },
  });
  const input = {
    ...workerBounds,
    operationKind: "notebook_summary" as const,
    snapshot: { policy: manifest.policy, manifest: workerManifest },
  };
  const identity = randomUUID();
  await assert.rejects(
    f.ledger.open(f.accountId, identity, input),
    /row-level security/,
  );
  await assert.rejects(
    f.replica.open(f.accountId, identity, {
      ...input,
      snapshot: limits.snapshot,
    }),
  );
  await assert.rejects(
    f.replica.open(f.accountId, identity, {
      ...input,
      operationKind: "interactive",
    }),
  );
  const opened = await f.replica.open(f.accountId, identity, input);
  assert.equal(opened.maxAttempts, 8);
  const retry = await f.replica.open(f.accountId, identity, {
    ...input,
    maxBudgetMicros: 400,
  });
  assert.equal(retry.maxBudgetMicros, 500);
  await assert.rejects(f.replica.reserve(f.accountId, identity, attempt), {
    code: "routing_task_mismatch",
  });
  for (let i = 0; i < 8; i++) {
    const lease = await f.replica.reserve(f.accountId, identity, {
      ...attempt,
      stage: "summary",
      stageKey: `leaf:${i}`,
    });
    const row = await owner("routing_attempts").where({ id: lease.id }).first();
    assert(new Date(row.leaseUntil).getTime() - Date.now() <= 180000);
    await f.replica.settle(f.accountId, lease, {
      outcome: "succeeded",
      costMicros: 20,
    });
  }
  await assert.rejects(
    f.replica.reserve(f.accountId, identity, {
      ...attempt,
      stage: "summary",
      stageKey: "reduce:root",
    }),
    { code: "routing_attempt_limit" },
  );
  assert.equal(
    (await f.replica.inspect(f.accountId, identity))?.spentMicros,
    160,
  );
});

test("worker operation shapes still enforce shared money, one quality escalation and a finite deadline", async () => {
  const f = await fixture();
  const workerBounds = { ...bounds, maxAttempts: 8, deadlineMs: 600000 };
  const workerManifest = generationRoutingManifestSchema.parse({
    ...manifest,
    workerLimits: { assistance: workerBounds },
  });
  const identity = randomUUID();
  await f.replica.open(f.accountId, identity, {
    ...workerBounds,
    operationKind: "assistance",
    snapshot: { policy: manifest.policy, manifest: workerManifest },
  });
  const lease = await f.replica.reserve(f.accountId, identity, {
    ...attempt,
    stage: "assistance_actions",
    quality: true,
    reserveMicros: 70,
  });
  await f.replica.settle(f.accountId, lease, {
    outcome: "failed",
    costMicros: 70,
  });
  await assert.rejects(
    f.replica.reserve(f.accountId, identity, {
      ...attempt,
      stage: "assistance_actions",
      stageKey: "next",
      quality: true,
    }),
    { code: "routing_quality_limit" },
  );
  await assert.rejects(
    f.replica.reserve(f.accountId, identity, {
      ...attempt,
      stage: "assistance_actions",
      stageKey: "next",
    }),
    { code: "routing_budget" },
  );
  await owner("routing_operations")
    .where({
      accountId: f.accountId,
      key: createHash("sha256").update(identity).digest("hex"),
    })
    .update({
      createdAt: owner.raw("now()-interval '11 minutes'"),
      deadline: owner.raw("now()-interval '1 minute'"),
    });
  await assert.rejects(
    f.replica.reserve(f.accountId, identity, {
      ...attempt,
      stage: "assistance_actions",
      stageKey: "next",
    }),
    { code: "routing_deadline" },
  );
});

test("ledger snapshots reject prompts, notes, raw errors and credentials", () => {
  for (const field of ["prompt", "sources", "apiKey", "providerBody"]) {
    assert.equal(
      routingOperationLimitsSchema.safeParse({
        ...limits,
        snapshot: { ...limits.snapshot, [field]: "PRIVATE" },
      }).success,
      false,
      field,
    );
  }
});

test("concurrent replicas cannot reserve overlapping attempts for one logical operation", async () => {
  const f = await fixture();
  const results = await Promise.allSettled([
    f.ledger.reserve(f.accountId, f.operation, attempt),
    f.replica.reserve(f.accountId, f.operation, attempt),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const failed = results.find((r) => r.status === "rejected");
  assert(failed?.status === "rejected");
  assert.equal(failed.reason.code, "routing_busy");
});

test("planner and answer share monetary, attempt and quality-escalation bounds", async () => {
  const f = await fixture();
  const first = await f.ledger.reserve(f.accountId, f.operation, attempt);
  await f.ledger.settle(f.accountId, first, {
    outcome: "failed",
    costMicros: 30,
  });
  const second = await f.ledger.reserve(f.accountId, f.operation, {
    ...attempt,
    quality: true,
  });
  await f.ledger.settle(f.accountId, second, {
    outcome: "succeeded",
    costMicros: 30,
  });
  await assert.rejects(
    f.ledger.reserve(f.accountId, f.operation, {
      ...attempt,
      stage: "ask_answer",
      quality: true,
    }),
    { code: "routing_quality_limit" },
  );
  await assert.rejects(
    f.ledger.reserve(f.accountId, f.operation, {
      ...attempt,
      stage: "ask_answer",
      reserveMicros: 50,
    }),
    { code: "routing_budget" },
  );
  const third = await f.ledger.reserve(f.accountId, f.operation, {
    ...attempt,
    stage: "ask_answer",
  });
  await f.ledger.settle(f.accountId, third, {
    outcome: "rejected",
    costMicros: 0,
  });
  assert.equal(
    typeof f.ledger.inspect,
    "function",
    "selection needs the same durable remaining budget",
  );
  const state = await f.replica.inspect(f.accountId, f.operation);
  assert.equal(state?.spentMicros, 60);
  assert.equal(state?.attempts.length, 3);
  await assert.rejects(
    f.ledger.reserve(f.accountId, f.operation, {
      ...attempt,
      stage: "ask_answer",
      reserveMicros: 1,
    }),
    { code: "routing_attempt_limit" },
  );
});

test("a successful stage is never blindly replayed when its result publication was lost", async () => {
  const f = await fixture();
  const first = await f.ledger.reserve(f.accountId, f.operation, attempt);
  await f.ledger.settle(f.accountId, first, { outcome: "succeeded" });
  await assert.rejects(f.replica.reserve(f.accountId, f.operation, attempt), {
    code: "routing_reconciliation_required",
  });
});

test("expired dispatched attempts become uncertain and retain spending across crash recovery", async () => {
  const f = await fixture();
  const first = await f.ledger.reserve(f.accountId, f.operation, attempt);
  await owner("routing_attempts")
    .where({ id: first.id })
    .update({ leaseUntil: owner.raw("now()-interval '1 second'") });
  assert.equal(
    (await f.replica.inspect(f.accountId, f.operation))?.state,
    "uncertain",
    "status recovery must persist uncertainty even when no fallback fits",
  );
  await assert.rejects(f.replica.reserve(f.accountId, f.operation, attempt), {
    code: "routing_uncertain",
  });
  const row = await owner("routing_attempts").where({ id: first.id }).first();
  assert.equal(row.outcome, "uncertain");
  assert.equal(row.costMicros, null);
  assert.equal(
    await f.ledger.settle(f.accountId, first, {
      outcome: "rejected",
      costMicros: 0,
    }),
    false,
    "a stale worker cannot refund the uncertain reservation",
  );
});

test("installation and account caps include concurrent reservations and uncertain costs", async () => {
  const f = await fixture(),
    g = await fixture();
  const daily = Number(
    (
      await owner("routing_attempts")
        .sum({ value: owner.raw("coalesce(cost_micros,reserved_micros)") })
        .first()
    )?.value ?? 0,
  );
  const cap = daily + 60;
  const a = randomUUID(),
    b = randomUUID();
  await f.ledger.open(f.accountId, a, {
    ...limits,
    maxInstallationDailyMicros: cap,
  });
  await g.ledger.open(g.accountId, b, {
    ...limits,
    maxInstallationDailyMicros: cap,
  });
  const outcomes = await Promise.allSettled([
    f.ledger.reserve(f.accountId, a, attempt),
    g.replica.reserve(g.accountId, b, attempt),
  ]);
  assert.equal(outcomes.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = outcomes.find((r) => r.status === "rejected");
  assert(rejected?.status === "rejected");
  assert.equal(rejected.reason.code, "routing_installation_budget");
  const own = randomUUID();
  await f.ledger.open(f.accountId, own, {
    ...limits,
    maxAccountDailyMicros: 20,
  });
  await assert.rejects(f.ledger.reserve(f.accountId, own, attempt), {
    code: "routing_account_budget",
  });
});

test("credit circuits exclude all sibling routes on the same credential, but not independent billing domains", async () => {
  const f = await fixture();
  const providerKey = randomUUID().replaceAll("-", "").repeat(2);
  await owner("routing_control").update({
    providerKeys: JSON.stringify({
      deepinfra: providerKey,
      minimax: "c".repeat(64),
    }),
  });
  const first = await f.ledger.reserve(f.accountId, f.operation, {
    ...attempt,
    providerKey,
  });
  await f.ledger.settle(f.accountId, first, {
    outcome: "rejected",
    costMicros: 0,
    errorCode: "provider_credit_exhausted",
    failure: { scope: "provider", acceptance: "rejected", retryAfterMs: null },
  });
  const g = await fixture();
  await owner("routing_control").update({
    providerKeys: JSON.stringify({
      deepinfra: providerKey,
      minimax: "c".repeat(64),
    }),
  });
  await assert.rejects(
    g.replica.reserve(g.accountId, g.operation, {
      ...attempt,
      providerKey,
      candidate: "hy4-flash",
      effort: "none",
    }),
    { code: "routing_circuit_open" },
  );
  assert.equal(
    await g.ledger.healthy(g.accountId, providerKey, "inkling-2-mini"),
    false,
  );
  assert.equal(
    await g.ledger.healthy(g.accountId, "c".repeat(64), "minimax-m3.1-flash"),
    true,
  );
});

test("RLS and lease tokens prevent cross-account reads, settlement and inactive-account dispatch", async () => {
  const f = await fixture(),
    g = await fixture();
  const first = await f.ledger.reserve(f.accountId, f.operation, attempt);
  assert.deepEqual(
    await tenant(db, g.accountId, (trx) =>
      trx("routing_attempts").where({ id: first.id }),
    ),
    [],
  );
  assert.equal(
    await g.ledger.settle(g.accountId, first, {
      outcome: "rejected",
      costMicros: 0,
    }),
    false,
  );
  assert.equal(
    await f.replica.settle(
      f.accountId,
      { ...first, leaseId: randomUUID() },
      { outcome: "rejected", costMicros: 0 },
    ),
    false,
  );
  await owner("accounts")
    .where({ id: g.accountId })
    .update({ adminSuspended: true });
  await assert.rejects(g.ledger.reserve(g.accountId, g.operation, attempt), {
    code: "routing_account_unavailable",
  });
  await assert.rejects(db("routing_circuits").select("*"), /permission denied/);
});

test("temporary endpoint pressure leaves siblings eligible and admits only one recovery probe", async () => {
  const f = await fixture(),
    g = await fixture(),
    h = await fixture();
  const providerKey = randomUUID().replaceAll("-", "").repeat(2);
  await owner("routing_control").update({
    providerKeys: JSON.stringify({
      deepinfra: providerKey,
      minimax: "c".repeat(64),
    }),
  });
  const first = await f.ledger.reserve(f.accountId, f.operation, {
    ...attempt,
    providerKey,
  });
  await f.ledger.settle(f.accountId, first, {
    outcome: "rejected",
    costMicros: 0,
    errorCode: "provider_rate_limited",
    failure: { scope: "endpoint", acceptance: "rejected", retryAfterMs: 1000 },
  });
  assert.equal(
    await f.ledger.healthy(f.accountId, providerKey, "llama-3.1-8b"),
    false,
  );
  assert.equal(
    await f.ledger.healthy(f.accountId, providerKey, "hy4-flash"),
    true,
  );
  await owner("routing_circuits")
    .where({ providerKey })
    .update({ retryAt: owner.raw("now()-interval '1 second'") });
  const results = await Promise.allSettled([
    g.replica.reserve(g.accountId, g.operation, { ...attempt, providerKey }),
    h.ledger.reserve(h.accountId, h.operation, { ...attempt, providerKey }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const winner = results[0].status === "fulfilled" ? g : h;
  const won = results.find((r) => r.status === "fulfilled");
  assert(won?.status === "fulfilled");
  await winner.ledger.settle(winner.accountId, won.value, {
    outcome: "succeeded",
    costMicros: 20,
  });
  assert.equal(
    await f.ledger.healthy(f.accountId, providerKey, "llama-3.1-8b"),
    true,
  );
});

test("an older concurrent success cannot clear a newer credit rejection", async () => {
  const f = await fixture(),
    g = await fixture();
  const providerKey = randomUUID().replaceAll("-", "").repeat(2);
  await owner("routing_control").update({
    providerKeys: JSON.stringify({
      deepinfra: providerKey,
      minimax: "c".repeat(64),
    }),
  });
  const a = await f.ledger.reserve(f.accountId, f.operation, {
    ...attempt,
    providerKey,
  });
  const b = await g.ledger.reserve(g.accountId, g.operation, {
    ...attempt,
    providerKey,
  });
  await f.ledger.settle(f.accountId, a, {
    outcome: "rejected",
    costMicros: 0,
    errorCode: "provider_credit_exhausted",
    failure: { scope: "provider", acceptance: "rejected", retryAfterMs: null },
  });
  await g.ledger.settle(g.accountId, b, {
    outcome: "succeeded",
    costMicros: 10,
  });
  assert.equal(
    await g.ledger.healthy(g.accountId, providerKey, "hy4-flash"),
    false,
  );
});

test("lowered current installation caps apply even to a previously pinned operation", async () => {
  const f = await fixture();
  assert.equal(
    await owner.schema.hasTable("routing_control"),
    true,
    "current hard limits must not be pinned away",
  );
  await db("routing_control")
    .where({ singleton: true })
    .update({ dailyMicros: 1 });
  try {
    await assert.rejects(f.ledger.reserve(f.accountId, f.operation, attempt), {
      code: "routing_installation_budget",
    });
  } finally {
    await db("routing_control")
      .where({ singleton: true })
      .update({ dailyMicros: 100000 });
  }
});

test("tenant ledger erasure cannot reset the installation's paid/uncertain daily usage", async () => {
  const f = await fixture(),
    g = await fixture();
  assert.equal(
    await owner.schema.hasTable("routing_usage"),
    true,
    "global totals survive scoped metadata erasure",
  );
  const before = Number(
    (
      await owner("routing_usage")
        .where({ scope: "installation" })
        .sum({ value: "micros" })
        .first()
    )?.value ?? 0,
  );
  await f.ledger.reserve(f.accountId, f.operation, attempt);
  await owner("accounts")
    .where({ id: f.accountId })
    .update({ adminSuspended: false, status: "deleting" });
  await tenant(worker, f.accountId, async (trx) => {
    await trx("routing_attempts").delete();
    await trx("routing_operations").delete();
  });
  await db("routing_control").update({ dailyMicros: before + 40 });
  try {
    await assert.rejects(g.ledger.reserve(g.accountId, g.operation, attempt), {
      code: "routing_installation_budget",
    });
  } finally {
    await db("routing_control").update({ dailyMicros: 100000 });
  }
});

test("published credential rotation fences old workers without refunding an accepted request", async () => {
  const f = await fixture(),
    g = await fixture();
  assert.equal(
    await owner.schema.hasColumn("routing_control", "provider_keys"),
    true,
    "worker-local credentials cannot overrule the published installation fence",
  );
  const lease = await f.ledger.reserve(f.accountId, f.operation, attempt);
  await db("routing_control").update({
    providerKeys: JSON.stringify({
      deepinfra: "d".repeat(64),
      minimax: "c".repeat(64),
    }),
  });
  try {
    await assert.rejects(g.ledger.reserve(g.accountId, g.operation, attempt), {
      code: "routing_credential_revoked",
    });
    assert.equal(
      await f.ledger.settle(f.accountId, lease, {
        outcome: "succeeded",
        costMicros: 20,
      }),
      false,
    );
    const row = await owner("routing_attempts").where({ id: lease.id }).first();
    assert.equal(Number(row.costMicros), 20);
    assert.equal(row.outcome, "failed");
    assert.equal(row.errorCode, "routing_stopped");
  } finally {
    await db("routing_control").update({
      providerKeys: JSON.stringify({
        deepinfra: "a".repeat(64),
        minimax: "c".repeat(64),
      }),
    });
  }
});

test("database settlement rejects nonterminal outcomes and uncertain refunds even outside the typed caller", async () => {
  const f = await fixture();
  const lease = await f.ledger.reserve(f.accountId, f.operation, attempt);
  for (const result of [
    { outcome: "reserved", costMicros: 0 },
    { outcome: "uncertain", costMicros: 0 },
    { outcome: "rejected" },
  ]) {
    await assert.rejects(
      tenant(db, f.accountId, (trx) =>
        trx.raw("SELECT grove_routing_settle(?::uuid,?::uuid,?::jsonb)", [
          lease.id,
          lease.leaseId,
          JSON.stringify(result),
        ]),
      ),
      /invalid routing settlement/,
    );
  }
  assert.equal(
    (await f.ledger.inspect(f.accountId, f.operation))?.spentMicros,
    40,
  );
});

test("worker retention compacts expired metadata without reopening a paid operation", async () => {
  const f = await fixture();
  const lease = await f.ledger.reserve(f.accountId, f.operation, attempt);
  await f.ledger.settle(f.accountId, lease, {
    outcome: "succeeded",
    costMicros: 20,
  });
  await owner("routing_operations")
    .where({ accountId: f.accountId })
    .update({
      createdAt: owner.raw("now()-interval '32 days'"),
      deadline: owner.raw("now()-interval '32 days'+interval '30 seconds'"),
    });
  assert.equal(typeof memory.pruneRoutingLedger, "function");
  await tenant(worker, f.accountId, (trx) =>
    memory.pruneRoutingLedger(trx, false),
  );
  assert.equal(
    (await owner("routing_attempts").where({ accountId: f.accountId })).length,
    0,
  );
  const [op] = await owner("routing_operations").where({
    accountId: f.accountId,
  });
  assert.equal(op.state, "stopped");
  assert.deepEqual(op.snapshot, {});
  await assert.rejects(f.ledger.reserve(f.accountId, f.operation, attempt), {
    code: "routing_stopped",
  });
});

test("worker erasure removes account routing metadata but preserves installation charges", async () => {
  const f = await fixture();
  await f.ledger.reserve(f.accountId, f.operation, attempt);
  const before = await owner("routing_usage").where({ scope: "installation" });
  await assert.rejects(
    tenant(worker, f.accountId, (trx) => memory.pruneRoutingLedger(trx, true)),
    /routing_account_not_erasing/,
  );
  await owner("accounts")
    .where({ id: f.accountId })
    .update({ status: "deleting" });
  await tenant(worker, f.accountId, (trx) =>
    memory.pruneRoutingLedger(trx, true),
  );
  assert.equal(
    (await owner("routing_operations").where({ accountId: f.accountId }))
      .length,
    0,
  );
  assert.equal(
    (await owner("routing_attempts").where({ accountId: f.accountId })).length,
    0,
  );
  assert.equal(
    (await owner("routing_usage").where({ scope: "account", key: f.accountId }))
      .length,
    0,
  );
  assert.deepEqual(
    await owner("routing_usage").where({ scope: "installation" }),
    before,
  );
  await assert.rejects(
    tenant(db, f.accountId, (trx) => memory.pruneRoutingLedger(trx, true)),
    /permission denied/,
  );
});

test("changed qualification manifests fence stale workers in database admission", async () => {
  const f = await fixture();
  await assert.rejects(
    f.ledger.reserve(f.accountId, f.operation, {
      ...attempt,
      manifestKey: "f".repeat(64),
    }),
    { code: "routing_policy_revoked" },
  );
});

test("additional routed sends consume existing inference request limits rather than a second budget system", async () => {
  const f = await fixture();
  await memory.budgetedInference(
    db,
    f.accountId,
    "generation",
    2,
    async (options) => {
      assert.equal(typeof options.onAdditionalAttempt, "function");
      await options.onAdditionalAttempt!();
      await assert.rejects(options.onAdditionalAttempt!(), {
        code: "inference_budget",
      });
      options.onUsage?.({ inputTokens: 20, outputTokens: 30 });
    },
  );
  const [row] = await owner("inference_usage").where({
    accountId: f.accountId,
    role: "generation",
  });
  assert.equal(Number(row.requests), 2);
  assert.equal(Number(row.inputTokens), 20);
  assert.equal(Number(row.outputTokens), 30);
});
