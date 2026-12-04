import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { tenant, type Knex } from "@lib/database";
import { InferenceError } from "@lib/ai";
import { GroveError, type Principal } from "@lib/shared/contracts";
import { askSchema, type AskResult, type AskWork } from "@lib/shared/models";
import { MemoryService } from "./index.ts";
import { RoutingLedger } from "./routing-ledger.ts";
import {
  reserveAction,
  ensureActionUnits,
  settleAction,
  settleNamedAction,
} from "./billing-quotas.ts";
import { withActionCacheWork } from "./action-context.ts";
import { checkpointTask, TaskError, type TaskHandler } from "./task-runner.ts";

type Authorization = Pick<
  Principal,
  "type" | "capabilities" | "connectionId" | "clientId" | "issuedAt"
>;
type Row = {
  id: string;
  accountId: string;
  actor: string;
  principalIdentity: Authorization;
  grantHash: string;
  fingerprint: string;
  sessionId: string | null;
  connectionId: string | null;
  profile: string;
  epoch: string | number;
  contentVersion: number;
  askVersion: number;
  status: Exclude<AskWork["status"], "recovering">;
  providerStartedAt: Date | null;
  inputCiphertext: Buffer | null;
  resultCiphertext: Buffer | null;
  createdAt: Date;
  expiresAt: Date;
};
export type AskExecution = {
  operationId: string;
  beforeAttempt: () => Promise<void>;
};
const active = (status: string) =>
  ["queued", "processing", "backoff"].includes(status);
const operation = (id: string) => `ask:${id}`;
const missing = () =>
  new GroveError("not_found", "Answer request is unavailable", 404);
const changed = () => new TaskError("ask_changed", false);
const unavailable = () =>
  new GroveError(
    "ask_unavailable",
    "Answers are unavailable. Search your notes instead.",
    503,
  );
function assertRead(
  principal: Principal,
  grant?: { capabilities: readonly string[] },
) {
  if (
    !principal.capabilities.includes("memory:read") ||
    (grant && !grant.capabilities.includes("memory:read"))
  )
    throw new GroveError("forbidden", "This connection cannot read notes", 403);
}
const hash = (secret: string, value: unknown) =>
  createHmac("sha256", secret).update(JSON.stringify(value)).digest("hex");
const actor = (secret: string, principal: Principal) =>
  hash(secret, [
    principal.type,
    principal.type === "session"
      ? (principal.sessionId ?? null)
      : (principal.connectionId ?? null),
  ]);
const configured = (key?: string): key is string =>
  !!key && /^[a-f\d]{64}$/i.test(key);
function crypt(
  key: string,
  row: Pick<Row, "accountId" | "id" | "profile" | "actor">,
  kind: "input" | "result",
) {
  const aad = Buffer.from(
    JSON.stringify([
      "grove-ask-v1",
      row.accountId,
      row.id,
      row.profile,
      row.actor,
      kind,
    ]),
  );
  const limit = kind === "input" ? 32768 : 262144;
  return {
    seal(value: unknown) {
      const plain = Buffer.from(JSON.stringify(value));
      if (plain.length + 28 > limit)
        throw new TaskError("ask_staging_limit", false);
      const iv = randomBytes(12),
        cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "hex"), iv);
      cipher.setAAD(aad);
      const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
    },
    open<T>(bytes: Buffer): T {
      if (bytes.length < 28 || bytes.length > limit) throw changed();
      const decipher = createDecipheriv(
        "aes-256-gcm",
        Buffer.from(key, "hex"),
        bytes.subarray(0, 12),
      );
      decipher.setAAD(aad);
      decipher.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(
        Buffer.concat([
          decipher.update(bytes.subarray(28)),
          decipher.final(),
        ]).toString(),
      ) as T;
    },
  };
}
async function grantHash(
  trx: Knex.Transaction,
  secret: string,
  connectionId: string | null,
) {
  const grant = connectionId
    ? await trx("connections").where({ id: connectionId }).first()
    : null;
  return hash(
    secret,
    grant
      ? [
          grant.clientId,
          grant.authorizedAfter,
          grant.capabilities,
          grant.personal,
          grant.allProjects,
          grant.projectIds,
          grant.revokedAt,
          grant.expiresAt,
        ]
      : null,
  );
}
async function valid(trx: Knex.Transaction, row: Row, service: MemoryService) {
  const account = await trx("accounts")
    .where({ id: row.accountId, status: "active", adminSuspended: false })
    .first();
  const profiles = await service.jobProfiles?.(trx),
    control = await trx("processing_control").first("epoch");
  return (
    !!account &&
    new Date(row.expiresAt).getTime() > Date.now() &&
    account.askVersion === row.askVersion &&
    account.contentVersion === row.contentVersion &&
    String(control.epoch) === String(row.epoch) &&
    (service.providers.generation?.profile ?? "disabled") === row.profile &&
    (!profiles || (profiles.generation ?? "disabled") === row.profile) &&
    (!row.sessionId ||
      !(
        await trx.raw("SELECT grove_session_revoked(?) AS revoked", [
          row.sessionId,
        ])
      ).rows[0].revoked) &&
    (await grantHash(trx, service.cursorSecret, row.connectionId)) ===
      row.grantHash
  );
}
async function stop(trx: Knex.Transaction, row: Row, status: Row["status"]) {
  await trx("ask_commands")
    .where({ id: row.id })
    .update({
      status,
      inputCiphertext: null,
      resultCiphertext: null,
      sessionId: null,
      principalIdentity: JSON.stringify({}),
    });
  await trx("background_tasks")
    .where({ id: row.id, kind: "ask_answer" })
    .whereIn("status", ["pending", "running"])
    .update({
      status: "cancelled",
      leaseId: null,
      leaseUntil: null,
      updatedAt: trx.fn.now(),
    });
  await settleNamedAction(
    trx,
    row.accountId,
    "ask",
    operation(row.id),
    "released",
  );
}

async function currentEvidence(trx: Knex.Transaction, result: AskResult) {
  const sources = await trx("memories")
    .whereIn(
      "id",
      result.sources.map((source) => source.id),
    )
    .where({ status: "active" })
    .where((q) =>
      q
        .whereNull("expiresAt")
        .orWhere("expiresAt", ">", trx.raw("clock_timestamp()")),
    )
    .select("id", "version", "projectId");
  return result.sources.every((source) =>
    sources.some(
      (current) =>
        current.id === source.id &&
        current.version === source.version &&
        current.projectId === source.projectId,
    ),
  );
}

export class AskJobs {
  constructor(
    private service: MemoryService,
    private key?: string,
  ) {}
  async request(principal: Principal, raw: unknown): Promise<AskWork> {
    const parsed = askSchema.parse(raw);
    if (parsed.mode !== "answer")
      throw new GroveError(
        "invalid_mode",
        "Use search for source results",
        400,
      );
    if (!configured(this.key)) throw unavailable();
    const { operationId = randomUUID(), ...input } = parsed;
    const admission =
      await this.service.providers.generation?.routingAdmission?.(
        "interactive",
        input.effort,
      );
    return this.service.access(
      principal,
      "self",
      async ({ trx, account, grant }) => {
        assertRead(principal, grant);
        const identity = actor(this.service.cursorSecret, principal),
          fingerprint = hash(this.service.cursorSecret, input);
        const cancelled = await trx("ask_cancellations")
          .where({ id: operationId })
          .first();
        if (cancelled)
          throw new GroveError(
            "ask_cancelled",
            "Answer request cancelled.",
            409,
          );
        const old = await trx<Row>("ask_commands")
          .where({ id: operationId })
          .first();
        if (old) {
          if (old.actor !== identity || old.fingerprint !== fingerprint)
            throw new GroveError(
              "operation_conflict",
              "This answer request ID was already used.",
              409,
            );
          return this.present(trx, old);
        }
        if (
          principal.sessionId &&
          (!principal.sessionExpiresAt || principal.sessionId.length > 256)
        )
          throw new GroveError("unauthorized", "Sign in to Grove", 401);
        const createdAt = new Date(),
          expiresAt = new Date(
            Math.min(
              createdAt.getTime() + 900000,
              principal.sessionExpiresAt ?? Infinity,
              grant?.expiresAt ? new Date(grant.expiresAt).getTime() : Infinity,
            ),
          );
        if (
          !Number.isFinite(expiresAt.getTime()) ||
          expiresAt.getTime() <= Date.now()
        )
          throw new GroveError("unauthorized", "Sign in to Grove", 401);
        const count = await trx("ask_commands")
          .whereIn("status", ["queued", "processing", "backoff"])
          .where("expiresAt", ">", trx.fn.now())
          .count("id AS total")
          .first();
        if (Number(count?.total ?? 0) >= 10)
          throw new GroveError(
            "queue_full",
            "Wait for existing answers to finish.",
            429,
          );
        const authorization: Authorization = {
          type: principal.type,
          capabilities: [...principal.capabilities],
          ...(principal.connectionId
            ? { connectionId: principal.connectionId }
            : {}),
          ...(principal.clientId ? { clientId: principal.clientId } : {}),
          ...(principal.issuedAt !== undefined
            ? { issuedAt: principal.issuedAt }
            : {}),
        };
        const row = {
          accountId: account.id,
          id: operationId,
          actor: identity,
          fingerprint,
          principalIdentity: authorization,
          connectionId: principal.connectionId ?? null,
          sessionId: principal.sessionId ?? null,
          profile: this.service.providers.generation?.profile ?? "disabled",
          epoch: (await trx("processing_control").first("epoch")).epoch,
          contentVersion: account.contentVersion,
          askVersion: account.askVersion,
          createdAt,
          expiresAt,
        } as Row;
        if (account.askEnabled && this.service.providers.generation)
          await reserveAction(
            this.service.db,
            trx,
            account.id,
            "ask",
            operation(row.id),
            1,
          );
        if (admission)
          await new RoutingLedger(this.service.db).openInTransaction(
            trx,
            account.id,
            operation(row.id),
            admission,
          );
        const [saved] = await trx<Row>("ask_commands")
          .insert({
            ...row,
            principalIdentity: trx.raw("?::jsonb", [
              JSON.stringify(authorization),
            ]),
            grantHash: await grantHash(
              trx,
              this.service.cursorSecret,
              row.connectionId,
            ),
            inputCiphertext: crypt(this.key!, row, "input").seal(input),
          })
          .returning("*");
        await trx("background_tasks").insert({
          id: row.id,
          accountId: row.accountId,
          kind: "ask_answer",
          dedupeKey: row.id,
          payload: JSON.stringify({ commandId: row.id }),
          expiresAt,
        });
        return this.present(trx, saved);
      },
    );
  }
  async get(principal: Principal, id: string): Promise<AskWork> {
    // Observation may erase expired/stale scratch, so use the short command lock,
    // never upgrade a shared account lock after taking a command/task lock.
    return this.service.access(principal, "self", async ({ trx, grant }) => {
      assertRead(principal, grant);
      const row = await trx<Row>("ask_commands")
        .where({ id, actor: actor(this.service.cursorSecret, principal) })
        .first();
      if (!row) throw missing();
      return this.present(trx, row);
    });
  }
  async cancel(principal: Principal, id: string) {
    return this.service.access(principal, "self", async ({ trx, grant }) => {
      assertRead(principal, grant);
      const identity = actor(this.service.cursorSecret, principal),
        row = await trx<Row>("ask_commands").where({ id }).first();
      if (row && row.actor !== identity) throw missing();
      await trx("ask_cancellations")
        .insert({ accountId: principal.accountId, id, actor: identity })
        .onConflict(["accountId", "id"])
        .ignore();
      if (
        (await trx("ask_cancellations").where({ id }).first()).actor !==
        identity
      )
        throw missing();
      if (row) await stop(trx, row, "cancelled");
      return { id, status: "cancelled" as const };
    });
  }
  private async present(trx: Knex.Transaction, row: Row): Promise<AskWork> {
    let status: AskWork["status"] = row.status,
      result: AskResult | null = null;
    if (
      (active(status) || status === "completed") &&
      (!configured(this.key) || !(await valid(trx, row, this.service)))
    ) {
      status =
        new Date(row.expiresAt).getTime() <= Date.now()
          ? "expired"
          : "cancelled";
      await stop(trx, row, status);
    }
    const task = await trx("background_tasks")
      .where({ id: row.id, kind: "ask_answer" })
      .first();
    if (active(status)) {
      if (!task || ["failed", "cancelled"].includes(task.status)) {
        status = row.providerStartedAt ? "uncertain" : "failed";
        await stop(trx, row, status);
      } else if (
        task.status === "running" &&
        new Date(task.leaseUntil).getTime() <= Date.now()
      )
        status = "recovering";
      else if (
        task.status === "pending" &&
        new Date(task.dueAt).getTime() > Date.now()
      )
        status = "backoff";
    }
    if (status === "completed" && row.resultCiphertext) {
      try {
        result = crypt(this.key!, row, "result").open<AskResult>(
          row.resultCiphertext,
        );
        if (!(await currentEvidence(trx, result))) throw changed();
      } catch {
        status = "cancelled";
        result = null;
        await stop(trx, row, status);
      }
    }
    return {
      id: row.id,
      status,
      result,
      expiresAt: new Date(row.expiresAt).toISOString(),
    };
  }
}

export async function expireAskCommands(trx: Knex.Transaction) {
  const rows = await trx<Row>("ask_commands")
    .where("expiresAt", "<=", trx.fn.now())
    .where((q) =>
      q
        .whereNotNull("inputCiphertext")
        .orWhereNotNull("resultCiphertext")
        .orWhereNotNull("sessionId"),
    )
    .orderBy("id")
    .limit(100);
  for (const row of rows) await stop(trx, row, "expired");
  return rows.length;
}

export function askHandlers(
  service: MemoryService,
  key?: string,
): Partial<Record<"ask_answer", TaskHandler>> {
  return {
    ask_answer: async (task, signal) => {
      if (!task.accountId || task.payload.commandId !== task.id)
        throw new TaskError("ask_invalid", false);
      signal = AbortSignal.any([signal, AbortSignal.timeout(180_000)]);
      const load = async (trx: Knex.Transaction) => {
        signal.throwIfAborted();
        const lease = await trx("background_tasks")
          .where({
            id: task.id,
            kind: "ask_answer",
            status: "running",
            leaseId: task.leaseId,
          })
          .where("leaseUntil", ">", trx.raw("clock_timestamp()"))
          .forUpdate()
          .first();
        const row = await trx<Row>("ask_commands")
          .where({ id: task.id })
          .forUpdate()
          .first();
        if (!lease || !row || !active(row.status)) throw changed();
        return row;
      };
      const row = await tenant(service.db, task.accountId, async (trx) => {
        await trx("accounts").where({ id: task.accountId }).forUpdate().first();
        const row = await load(trx);
        if (!configured(key) || !(await valid(trx, row, service))) {
          await stop(trx, row, "cancelled");
          return null;
        }
        if (row.providerStartedAt) {
          await stop(trx, row, "uncertain");
          return null;
        }
        await trx("ask_commands")
          .where({ id: row.id })
          .update({ status: "processing" });
        return row;
      });
      if (!row || !configured(key)) return { complete: true };
      const principal: Principal = {
        ...row.principalIdentity,
        accountId: row.accountId,
        subject: (
          await tenant(service.db, row.accountId, (trx) =>
            trx("accounts").where({ id: row.accountId }).first("clerkSubject"),
          )
        ).clerkSubject,
        ...(row.sessionId ? { sessionId: row.sessionId } : {}),
        sessionExpiresAt: new Date(row.expiresAt).getTime(),
      };
      const guard = async (trx: Knex.Transaction) => {
        const current = await load(trx);
        if (!(await valid(trx, current, service))) throw changed();
      };
      const scoped = service.forBackgroundTask(guard);
      try {
        const input = askSchema.parse(
          crypt(key, row, "input").open(row.inputCiphertext!),
        );
        const reservation = await scoped.access(
          principal,
          "self",
          async ({ trx, account }) =>
            account.askEnabled && service.providers.generation
              ? reserveAction(
                  service.db,
                  trx,
                  row.accountId,
                  "ask",
                  operation(row.id),
                  1,
                )
              : null,
        );
        const beforeAttempt = () =>
          scoped.access(principal, "self", async ({ trx }) => {
            await trx("ask_commands")
              .where({ id: row.id })
              .whereNull("providerStartedAt")
              .update({ providerStartedAt: trx.fn.now() });
          });
        const work = await withActionCacheWork(
          async () => {
            await scoped.access(principal, "self", async ({ trx }) => {
              await ensureActionUnits(service.db, trx, reservation, 5);
              await trx("ask_commands")
                .where({ id: row.id })
                .whereNull("providerStartedAt")
                .update({ providerStartedAt: trx.fn.now() });
            });
          },
          () =>
            scoped.executeAsk(
              principal,
              input,
              { operationId: operation(row.id), beforeAttempt },
              signal,
            ),
        );
        signal.throwIfAborted();
        await scoped.access(principal, "self", async ({ trx }) => {
          if (!(await currentEvidence(trx, work.value))) throw changed();
          if (work.value.answer)
            await ensureActionUnits(
              service.db,
              trx,
              reservation,
              work.cached ? 1 : 5,
            );
          await settleAction(
            trx,
            reservation,
            work.value.answer ? "completed" : "released",
          );
          const result: AskResult = {
            ...work.value,
            usage: {
              feature: "ask",
              status: work.cached ? "cached" : work.mixed ? "mixed" : "fresh",
              actions: reservation
                ? work.value.answer
                  ? work.cached
                    ? 0.2
                    : 1
                  : 0
                : null,
            },
          };
          await trx("ask_commands")
            .where({ id: row.id })
            .update({
              status: "completed",
              inputCiphertext: null,
              resultCiphertext: crypt(key, row, "result").seal(result),
            });
          await checkpointTask(trx, task, { complete: true });
        });
        return { complete: true };
      } catch (error) {
        await tenant(service.db, row.accountId, async (trx) => {
          await trx("accounts")
            .where({ id: row.accountId })
            .forUpdate()
            .first();
          const current = await load(trx).catch(() => null);
          if (!current) return;
          await stop(
            trx,
            current,
            !(await valid(trx, current, service))
              ? "cancelled"
              : error instanceof InferenceError &&
                  error.failure?.acceptance === "rejected"
                ? "failed"
                : current.providerStartedAt
                  ? "uncertain"
                  : "failed",
          );
        });
        throw new TaskError("ask_stopped", false);
      }
    },
  };
}
