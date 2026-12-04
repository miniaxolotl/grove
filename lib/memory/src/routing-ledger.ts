import { createHash } from "node:crypto";
import { tenant, withDatabaseSignal, type Knex } from "@lib/database";
import { InferenceError } from "@lib/ai";
import {
  generationCandidateIdSchema,
  routingHashSchema,
  routingIdentitySchema,
  routingOperationLimitsSchema,
  routingAttemptSchema,
  routingSettlementSchema,
  routingAttemptLeaseSchema,
  type GenerationCandidateId,
  type RoutingOperationLimits,
  type RoutingAttemptInput,
  type RoutingSettlement,
  type RoutingAttemptLease,
} from "@lib/shared/models";
import { uuidSchema } from "@lib/shared/contracts";
export type {
  RoutingOperationLimits,
  RoutingAttemptInput,
  RoutingSettlement,
  RoutingAttemptLease,
} from "@lib/shared/models";
const key = (identity: string) =>
  createHash("sha256").update(identity).digest("hex");

export async function pruneRoutingLedger(
  trx: Knex.Transaction,
  erasing: boolean,
) {
  return Number(
    (await trx.raw("SELECT grove_routing_cleanup(?) AS cleared", [erasing]))
      .rows[0].cleared,
  );
}

/** Metadata-only admission. Callers retain source/permission/publication fences.
 * No SQL transaction remains open while a provider request runs. */
export class RoutingLedger {
  constructor(private db: Knex) {}
  async inspect(accountId: string, identity: string) {
    return tenant(this.db, accountId, async (trx) => {
      await trx.raw("SELECT grove_routing_expire(?)", [key(identity)]);
      const op = await trx("routing_operations")
        .where({ key: key(identity) })
        .first();
      if (!op) return null;
      const rows = await trx("routing_attempts")
        .where({ operationKey: key(identity) })
        .orderBy("createdAt")
        .orderBy("id");
      const attempts = rows.map((row) => ({
        id: row.id as string,
        stage: row.stage as RoutingAttemptInput["stage"],
        stageKey: row.stageKey as string,
        candidate: row.candidate as GenerationCandidateId,
        outcome: row.outcome as "reserved" | RoutingSettlement["outcome"],
        quality: row.quality as boolean,
        costMicros: row.costMicros === null ? null : Number(row.costMicros),
        errorCode: row.errorCode as string | null,
        reservedMicros: Number(row.reservedMicros),
      }));
      return {
        snapshot: op.snapshot as RoutingOperationLimits["snapshot"],
        deadline: new Date(op.deadline),
        maxBudgetMicros: Number(op.maxBudgetMicros),
        maxAttempts: op.maxAttempts as number,
        maxQualityEscalations: op.maxQualityEscalations as number,
        state: op.state as "open" | "stopped" | "uncertain",
        attempts,
        spentMicros: attempts.reduce(
          (sum, row) => sum + (row.costMicros ?? row.reservedMicros),
          0,
        ),
      };
    });
  }
  async open(
    accountId: string,
    identity: string,
    input: RoutingOperationLimits,
  ) {
    return tenant(this.db, accountId, (trx) =>
      this.openInTransaction(trx, accountId, identity, input),
    );
  }
  /** Pin beside the owning durable command/outbox insert. Caller authorization
   * and account/model locks belong to that transaction; no remote I/O runs here. */
  async openInTransaction(
    trx: Knex.Transaction,
    accountId: string,
    identity: string,
    input: RoutingOperationLimits,
  ) {
    uuidSchema.parse(accountId);
    const { rows } = await trx.raw(
      "SELECT current_setting('grove.account_id',true)=? AS matched",
      [accountId],
    );
    if (!rows[0]?.matched)
      throw new InferenceError("routing_tenant_required", false);
    routingIdentitySchema.parse(identity);
    const { deadlineMs, operationKind, ...limits } =
      routingOperationLimitsSchema.parse(input);
    const { epoch } = await trx("processing_control").first("epoch");
    await trx("routing_operations")
      .insert({
        accountId,
        key: key(identity),
        ...(operationKind !== "interactive" ? { operationKind } : {}),
        ...limits,
        snapshot: JSON.stringify(limits.snapshot),
        epoch,
        deadline: trx.raw("now() + (? * interval '1 millisecond')", [
          deadlineMs,
        ]),
      })
      .onConflict(["accountId", "key"])
      .ignore();
    const row = await trx("routing_operations")
      .where({ accountId, key: key(identity) })
      .first();
    if (row.state !== "open")
      throw new InferenceError(
        row.state === "uncertain" ? "routing_uncertain" : "routing_stopped",
        false,
      );
    if ((row.operationKind ?? "interactive") !== operationKind)
      throw new InferenceError("routing_task_mismatch", false);
    if (row.snapshot.effort !== limits.snapshot.effort)
      throw new InferenceError("routing_effort_changed", false);
    return {
      snapshot: row.snapshot as RoutingOperationLimits["snapshot"],
      maxAttempts: row.maxAttempts as number,
      maxQualityEscalations: row.maxQualityEscalations as number,
      maxBudgetMicros: Number(row.maxBudgetMicros),
      maxAccountDailyMicros: Number(row.maxAccountDailyMicros),
      maxInstallationDailyMicros: Number(row.maxInstallationDailyMicros),
      deadline: new Date(row.deadline),
    };
  }
  async reserve(
    accountId: string,
    identity: string,
    input: RoutingAttemptInput,
  ): Promise<RoutingAttemptLease> {
    const spec = routingAttemptSchema.parse(input);
    const result = await tenant(
      this.db,
      accountId,
      async (trx) =>
        (
          await trx.raw("SELECT grove_routing_reserve(?,?::jsonb) AS result", [
            key(identity),
            JSON.stringify(spec),
          ])
        ).rows[0].result,
    );
    // Throw outside the transaction: crash/uncertain recovery must stay committed.
    if (result.error)
      throw new InferenceError(
        result.error,
        ["routing_busy", "routing_circuit_open"].includes(result.error),
      );
    return routingAttemptLeaseSchema.parse(result);
  }
  async settle(
    accountId: string,
    lease: RoutingAttemptLease,
    input: RoutingSettlement,
  ): Promise<boolean> {
    const result = routingSettlementSchema.parse(input);
    return withDatabaseSignal(undefined, () =>
      tenant(
        this.db,
        accountId,
        async (trx) =>
          (
            await trx.raw(
              "SELECT grove_routing_settle(?::uuid,?::uuid,?::jsonb) AS saved",
              [
                uuidSchema.parse(lease.id),
                uuidSchema.parse(lease.leaseId),
                JSON.stringify(result),
              ],
            )
          ).rows[0].saved as boolean,
      ),
    );
  }
  async healthy(
    accountId: string,
    providerKey: string,
    candidate: GenerationCandidateId,
  ) {
    return tenant(
      this.db,
      accountId,
      async (trx) =>
        (
          await trx.raw("SELECT grove_routing_healthy(?,?) AS healthy", [
            routingHashSchema.parse(providerKey),
            generationCandidateIdSchema.parse(candidate),
          ])
        ).rows[0].healthy as boolean,
    );
  }
}
