import { tenant, type Knex } from "@lib/database";
import { GroveError, type Principal } from "@lib/shared/contracts";
import {
  conversationTurnSchema,
  type ConversationTurnRequest,
} from "@lib/shared/conversations";
import type { ImportSuggestionWork } from "@lib/shared/document-imports";
import { MemoryService, sessionPrincipal } from "./index.ts";
import { RoutingLedger } from "./routing-ledger.ts";
import { settleNamedAction } from "./billing-quotas.ts";
import { TaskError, type TaskHandler } from "./task-runner.ts";
import { InferenceError } from "@lib/ai";

type Row = {
  id: string;
  accountId: string;
  conversationId: string;
  sessionId: string | null;
  profile: string;
  epoch: string | number;
  contentVersion: number;
  askVersion: number;
  conversationVersion: number;
  toolsVersion: number;
  documentsVersion: number;
  requestedDocumentsVersion: number | null;
  status: Exclude<ImportSuggestionWork["status"], "recovering">;
  providerStartedAt: Date | null;
  expiresAt: Date;
};
const active = (status: string) =>
  ["queued", "processing", "backoff"].includes(status);
const operation = (id: string) => `turn:${id}`;
const missing = () => new GroveError("not_found", "Reply is unavailable", 404);

/** Adds observation to the existing chat read; never starts or repeats work. */
export async function conversationWork(trx: Knex.Transaction, ids: string[]) {
  const rows = ids.length
    ? ((await trx("conversation_commands as c")
        .leftJoin("background_tasks as t", (join) =>
          join.on("t.id", "c.id").andOn("t.account_id", "c.account_id"),
        )
        .whereIn("c.id", ids)
        .select(
          "c.*",
          "t.status as taskStatus",
          "t.leaseUntil as taskLeaseUntil",
          "t.dueAt as taskDueAt",
        )) as (Row & {
        taskStatus: string | null;
        taskLeaseUntil: Date | null;
        taskDueAt: Date | null;
      })[])
    : [];
  return new Map(
    rows.map((row) => {
      const id = row.id;
      let status: ImportSuggestionWork["status"] = row.status;
      if (active(status)) {
        if (new Date(row.expiresAt).getTime() <= Date.now()) status = "expired";
        else if (!row.taskStatus || row.taskStatus === "failed")
          status = "failed";
        else if (row.taskStatus === "cancelled") status = "cancelled";
        else if (
          row.taskStatus === "running" &&
          new Date(row.taskLeaseUntil!).getTime() <= Date.now()
        )
          status = "recovering";
        else if (
          row.taskStatus === "pending" &&
          new Date(row.taskDueAt!).getTime() > Date.now()
        )
          status = "backoff";
      }
      return [
        id,
        {
          work: {
            id,
            status,
            expiresAt: new Date(row.expiresAt).toISOString(),
          },
          ...(!active(status) &&
          status !== "recovering" &&
          status !== "completed"
            ? {
                status: "failed" as const,
                error:
                  status === "uncertain"
                    ? "Reply not confirmed. Ask a new question to make another AI request."
                    : status === "cancelled"
                      ? "Reply cancelled."
                      : status === "expired"
                        ? "Reply request expired."
                        : "Reply could not finish. Ask again when you’re ready.",
              }
            : {}),
        },
      ] as const;
    }),
  );
}

async function stop(trx: Knex.Transaction, row: Row, status: Row["status"]) {
  await trx("conversation_commands")
    .where({ id: row.id })
    .update({ status, sessionId: null });
  await trx("conversation_turns")
    .where({ id: row.id, status: "pending" })
    .update({
      status: "failed",
      error:
        status === "uncertain"
          ? "Reply not confirmed. Ask a new question to make another AI request."
          : "Reply stopped.",
      leaseId: null,
      leaseUntil: null,
    });
  await trx("background_tasks")
    .where({ id: row.id, kind: "conversation_turn" })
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

async function valid(
  trx: Knex.Transaction,
  row: Row,
  service: MemoryService,
  pending = true,
) {
  const account = await trx("accounts")
    .where({ id: row.accountId, status: "active", adminSuspended: false })
    .first();
  const chat = await trx("conversations")
    .where({
      id: row.conversationId,
      version: row.conversationVersion,
      toolsVersion: row.toolsVersion,
      documentsVersion: row.documentsVersion,
    })
    .first();
  const turn = await trx("conversation_turns")
    .where({ id: row.id, conversationId: row.conversationId })
    .modify((q) => {
      if (pending) q.where({ status: "pending" });
    })
    .first();
  const control = await trx("processing_control").first("epoch");
  const profiles = await service.jobProfiles?.(trx);
  const revoked =
    row.sessionId &&
    (
      await trx.raw("SELECT grove_session_revoked(?) AS revoked", [
        row.sessionId,
      ])
    ).rows[0].revoked;
  return (
    !!account &&
    !!chat &&
    !!turn &&
    !revoked &&
    new Date(row.expiresAt).getTime() > Date.now() &&
    account.contentVersion === row.contentVersion &&
    account.askVersion === row.askVersion &&
    String(control?.epoch) === String(row.epoch) &&
    (service.providers.generation?.profile ?? "disabled") === row.profile &&
    (!profiles || (profiles.generation ?? "disabled") === row.profile)
  );
}

export class ConversationJobs {
  constructor(private service: MemoryService) {}
  async request(
    principal: Principal,
    conversationId: string,
    raw: ConversationTurnRequest,
  ) {
    const input = conversationTurnSchema.parse(raw);
    const provider = this.service.providers.generation;
    const admission = await provider?.routingAdmission?.(
      "interactive",
      input.effort,
    );
    const acceptedAt = new Date(),
      expiresAt = new Date(
        Math.min(
          acceptedAt.getTime() + 15 * 60_000,
          principal.sessionExpiresAt ?? Infinity,
        ),
      );
    return this.service.conversations.turn(
      principal,
      conversationId,
      input,
      undefined,
      {
        kind: "accept",
        expiresAt,
        commit: async (trx, snapshot) => {
          if (
            await trx("conversation_command_cancellations")
              .where({ id: input.id })
              .first()
          )
            throw new GroveError(
              "conversation_cancelled",
              "Reply cancelled.",
              409,
            );
          if (
            principal.type !== "session" ||
            expiresAt.getTime() <= Date.now() ||
            !Number.isFinite(expiresAt.getTime()) ||
            (principal.sessionId &&
              (!principal.sessionExpiresAt || principal.sessionId.length > 256))
          )
            throw new GroveError("unauthorized", "Sign in to Grove", 401);
          const { epoch } = await trx("processing_control").first("epoch");
          await trx("conversation_commands").insert({
            accountId: principal.accountId,
            id: input.id,
            conversationId,
            sessionId: principal.sessionId ?? null,
            profile: provider?.profile ?? "disabled",
            epoch,
            ...snapshot,
            requestedDocumentsVersion: input.documentsVersion ?? null,
            createdAt: acceptedAt,
            expiresAt,
          });
          if (admission)
            await new RoutingLedger(this.service.db).openInTransaction(
              trx,
              principal.accountId,
              operation(input.id),
              admission,
            );
          await trx("background_tasks").insert({
            id: input.id,
            accountId: principal.accountId,
            kind: "conversation_turn",
            dedupeKey: input.id,
            payload: JSON.stringify({ commandId: input.id }),
            expiresAt,
          });
        },
      },
    );
  }
  async cancel(principal: Principal, conversationId: string, id: string) {
    await this.service.access(principal, "admin", async ({ trx }) => {
      const row = await trx<Row>("conversation_commands")
        .where({ id, conversationId })
        .first();
      if (
        !(await trx("conversations").where({ id: conversationId }).first("id"))
      )
        throw missing();
      await trx("conversation_command_cancellations")
        .insert({ accountId: principal.accountId, id, conversationId })
        .onConflict(["accountId", "id"])
        .ignore();
      if (!row) return;
      if (active(row.status)) await stop(trx, row, "cancelled");
    });
    return this.service.conversations.get(principal, conversationId);
  }
}

export async function expireConversationCommands(trx: Knex.Transaction) {
  const rows = await trx<Row>("conversation_commands")
    .where("expiresAt", "<=", trx.fn.now())
    .where((q) =>
      q
        .whereNotNull("sessionId")
        .orWhereIn("status", ["queued", "processing", "backoff"]),
    )
    .orderBy("id")
    .limit(100);
  for (const row of rows)
    await stop(trx, row, active(row.status) ? "expired" : row.status);
  return rows.length;
}

export function conversationHandlers(
  service: MemoryService,
): Partial<Record<"conversation_turn", TaskHandler>> {
  return {
    conversation_turn: async (task, signal) => {
      if (!task.accountId || task.payload.commandId !== task.id)
        throw new TaskError("conversation_invalid", false);
      const load = async (trx: Knex.Transaction) => {
        signal.throwIfAborted();
        const lease = await trx("background_tasks")
          .where({
            id: task.id,
            kind: "conversation_turn",
            status: "running",
            leaseId: task.leaseId,
          })
          .where("leaseUntil", ">", trx.raw("clock_timestamp()"))
          .forUpdate()
          .first();
        const row = await trx<Row>("conversation_commands")
          .where({ id: task.id })
          .first();
        if (!lease || !row)
          throw new TaskError("conversation_superseded", false);
        return row;
      };
      const row = await tenant(service.db, task.accountId, async (trx) => {
        await trx("accounts").where({ id: task.accountId }).forUpdate().first();
        const row = await load(trx);
        if (!active(row.status)) return null;
        if (!(await valid(trx, row, service))) {
          await stop(trx, row, "cancelled");
          return null;
        }
        if (row.providerStartedAt) {
          await stop(trx, row, "uncertain");
          return null;
        }
        await trx("conversation_commands")
          .where({ id: row.id })
          .update({ status: "processing" });
        return row;
      });
      if (!row) return { complete: true };
      const saved = await tenant(service.db, task.accountId, async (trx) => ({
        account: await trx("accounts")
          .where({ id: task.accountId })
          .first("clerkSubject"),
        turn: await trx("conversation_turns")
          .where({ id: task.id, conversationId: row.conversationId })
          .first(),
      }));
      const principal = {
        ...sessionPrincipal(task.accountId, saved.account.clerkSubject),
        ...(row.sessionId ? { sessionId: row.sessionId } : {}),
        sessionExpiresAt: new Date(row.expiresAt).getTime(),
      };
      const guard = async (trx: Knex.Transaction) => {
        const current = await load(trx);
        if (!active(current.status) || !(await valid(trx, current, service)))
          throw new TaskError("conversation_changed", false);
      };
      const scoped = service.forBackgroundTask(guard);
      try {
        await scoped.conversations.turn(
          principal,
          row.conversationId,
          {
            id: row.id,
            query: saved.turn.question,
            format: saved.turn.format,
            ...(saved.turn.effort ? { effort: saved.turn.effort } : {}),
            expectedVersion: saved.turn.position - 1,
            ...(saved.turn.refreshSources ? { refreshSources: true } : {}),
            ...(saved.turn.context ? { context: saved.turn.context } : {}),
            ...(row.requestedDocumentsVersion !== null
              ? { documentsVersion: row.requestedDocumentsVersion }
              : {}),
          },
          signal,
          {
            kind: "execute",
            leaseId: task.leaseId,
            beforeAttempt: () =>
              scoped.access(principal, "admin", async ({ trx }) => {
                await trx("conversation_commands")
                  .where({ id: row.id })
                  .whereNull("providerStartedAt")
                  .update({ providerStartedAt: trx.fn.now() });
              }),
            published: async (trx) => {
              await guard(trx);
              await trx("conversation_commands")
                .where({ id: row.id })
                .update({ status: "completed", sessionId: null });
            },
          },
        );
        return { complete: true };
      } catch (error) {
        await tenant(service.db, task.accountId, async (trx) => {
          await trx("accounts")
            .where({ id: task.accountId })
            .forUpdate()
            .first();
          const current = await load(trx).catch(() => null);
          if (!current || !active(current.status)) return;
          await stop(
            trx,
            current,
            !(await valid(trx, current, service, false))
              ? "cancelled"
              : error instanceof InferenceError &&
                  error.failure?.acceptance === "rejected"
                ? "failed"
                : current.providerStartedAt
                  ? "uncertain"
                  : "failed",
          );
        });
        throw new TaskError("conversation_stopped", false);
      }
    },
  };
}
