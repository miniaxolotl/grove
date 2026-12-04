import { tenant, type Knex } from "@lib/database";
import { GroveError, type Principal } from "@lib/shared/contracts";
import {
  importBatchConfirmSchema,
  type ImportSuggestionWork,
} from "@lib/shared/document-imports";
import { InferenceError } from "@lib/ai";
import { MemoryService, sessionPrincipal } from "./index.ts";
import { DocumentImports } from "./document-imports.ts";
import { RoutingLedger } from "./routing-ledger.ts";
import { fingerprint } from "./tasks.ts";
import { TaskError, type TaskHandler } from "./task-runner.ts";

type Row = {
  id: string;
  accountId: string;
  batchId: string;
  expectedVersion: number;
  fingerprint: string;
  sessionId: string | null;
  profile: string;
  epoch: string | number;
  contentVersion: number;
  status: Exclude<ImportSuggestionWork["status"], "recovering">;
  createdAt: Date;
  providerStartedAt: Date | null;
  expiresAt: Date;
};
const unavailable = () =>
  new GroveError(
    "suggestions_unavailable",
    "Suggestions are unavailable. Choose notebooks manually.",
    503,
  );
const changed = () =>
  new GroveError(
    "import_changed",
    "Import changed. Review it before trying again.",
    409,
  );
const terminal = (status: Row["status"]) =>
  !["queued", "processing", "backoff"].includes(status);
const operation = (id: string) => `import-suggestion:${id}`;

async function valid(trx: Knex.Transaction, row: Row, service: MemoryService) {
  const account = await trx("accounts")
    .where({
      id: row.accountId,
      status: "active",
      adminSuspended: false,
      filingEnabled: true,
    })
    .first();
  const batch = await trx("document_import_batches")
    .where({ id: row.batchId, status: "ready", version: row.expectedVersion })
    .where("expiresAt", ">", trx.fn.now())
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
    !!batch &&
    !revoked &&
    new Date(row.expiresAt).getTime() > Date.now() &&
    String(row.epoch) === String(control?.epoch) &&
    account.contentVersion === row.contentVersion &&
    service.providers.generation?.profile === row.profile &&
    (!profiles || profiles.generation === row.profile)
  );
}
async function stop(trx: Knex.Transaction, row: Row, status: Row["status"]) {
  await trx("import_suggestion_commands")
    .where({ id: row.id })
    .update({ status, sessionId: null });
  await trx("background_tasks")
    .where({ id: row.id, kind: "import_suggestion" })
    .whereIn("status", ["pending", "running"])
    .update({
      status: "cancelled",
      leaseId: null,
      leaseUntil: null,
      updatedAt: trx.fn.now(),
    });
}
async function present(
  trx: Knex.Transaction,
  row: Row,
  service: MemoryService,
): Promise<ImportSuggestionWork> {
  if (!terminal(row.status) && !(await valid(trx, row, service))) {
    row.status =
      new Date(row.expiresAt).getTime() <= Date.now() ? "expired" : "cancelled";
    await stop(trx, row, row.status);
  }
  const task = await trx("background_tasks")
    .where({ id: row.id, kind: "import_suggestion" })
    .first();
  let status: ImportSuggestionWork["status"] = row.status;
  if (!terminal(row.status)) {
    if (!task || task.status === "failed") status = "failed";
    else if (task.status === "cancelled") status = "cancelled";
    else if (
      task?.status === "running" &&
      new Date(task.leaseUntil).getTime() <= Date.now()
    )
      status = "recovering";
    else if (
      task?.status === "pending" &&
      new Date(task.dueAt).getTime() > Date.now()
    )
      status = "backoff";
    if (status === "failed" || status === "cancelled")
      await stop(trx, row, status);
  }
  return {
    id: row.id,
    status,
    expiresAt: new Date(row.expiresAt).toISOString(),
  };
}

/** Only bounded identities/versions are staged. Prose stays in the existing scoped
 * import draft tables; broker messages contain the opaque command ID only. */
export class ImportSuggestions {
  constructor(private service: MemoryService) {}
  async request(principal: Principal, batchId: string, raw: unknown) {
    const input = importBatchConfirmSchema.parse(raw),
      provider = this.service.providers.generation;
    const admission = await provider?.routingAdmission?.();
    return this.service.access(principal, "admin", async ({ trx, account }) => {
      const hash = fingerprint({ batchId, ...input });
      const old = await trx<Row>("import_suggestion_commands")
        .where({ id: input.id })
        .first();
      if (old) {
        if (old.fingerprint !== hash) throw changed();
        return present(trx, old, this.service);
      }
      if (!provider) throw unavailable();
      if (
        principal.sessionExpiresAt !== undefined &&
        (!Number.isFinite(principal.sessionExpiresAt) ||
          principal.sessionExpiresAt <= Date.now())
      )
        throw new GroveError("unauthorized", "Sign in to Grove", 401);
      if (
        principal.sessionId &&
        (!principal.sessionExpiresAt || principal.sessionId.length > 256)
      )
        throw new GroveError("unauthorized", "Sign in to Grove", 401);
      const batch = await trx("document_import_batches")
        .where({ id: batchId, status: "ready", version: input.expectedVersion })
        .where("expiresAt", ">", trx.fn.now())
        .first();
      const configured = await this.service.jobProfiles?.(trx);
      if (
        !account.filingEnabled ||
        account.adminSuspended ||
        !batch ||
        (configured && configured.generation !== provider.profile)
      )
        throw changed();
      if (
        await trx("import_suggestion_commands")
          .where({ batchId })
          .whereIn("status", ["queued", "processing", "backoff"])
          .first()
      )
        throw new GroveError(
          "import_suggestion_busy",
          "Suggestions are already running.",
          409,
        );
      const { epoch } = await trx("processing_control").first("epoch");
      const acceptedAt = new Date();
      const expiry = new Date(
        Math.min(
          acceptedAt.getTime() + 15 * 60_000,
          new Date(batch.expiresAt).getTime(),
          principal.sessionExpiresAt ?? Infinity,
        ),
      );
      const [row] = await trx<Row>("import_suggestion_commands")
        .insert({
          accountId: account.id,
          id: input.id,
          batchId,
          expectedVersion: input.expectedVersion,
          fingerprint: hash,
          sessionId: principal.sessionId ?? null,
          profile: provider.profile,
          epoch,
          contentVersion: account.contentVersion,
          createdAt: acceptedAt,
          expiresAt: expiry,
        })
        .returning("*");
      if (admission)
        await new RoutingLedger(this.service.db).openInTransaction(
          trx,
          account.id,
          operation(input.id),
          admission,
        );
      await trx("background_tasks").insert({
        id: input.id,
        accountId: account.id,
        kind: "import_suggestion",
        dedupeKey: input.id,
        payload: JSON.stringify({ commandId: input.id }),
        expiresAt: expiry,
      });
      return present(trx, row, this.service);
    });
  }
  async get(principal: Principal, id: string) {
    return this.service.access(principal, "admin", async ({ trx }) => {
      const row = await trx<Row>("import_suggestion_commands")
        .where({ id })
        .first();
      if (!row)
        throw new GroveError("not_found", "Suggestions are unavailable", 404);
      return present(trx, row, this.service);
    });
  }
  async cancel(principal: Principal, id: string) {
    return this.service.access(principal, "admin", async ({ trx }) => {
      const row = await trx<Row>("import_suggestion_commands")
        .where({ id })
        .first();
      if (!row)
        throw new GroveError("not_found", "Suggestions are unavailable", 404);
      if (!terminal(row.status)) await stop(trx, row, "cancelled");
      return { cancelled: true };
    });
  }
}

export async function expireImportSuggestions(trx: Knex.Transaction) {
  const rows = await trx<Row>("import_suggestion_commands")
    .where("expiresAt", "<=", trx.fn.now())
    .where((q) =>
      q
        .whereNotNull("sessionId")
        .orWhereIn("status", ["queued", "processing", "backoff"]),
    )
    .orderBy("id")
    .limit(100);
  for (const row of rows)
    await stop(trx, row, terminal(row.status) ? row.status : "expired");
  return rows.length;
}

export function importSuggestionHandlers(
  service: MemoryService,
): Partial<Record<"import_suggestion", TaskHandler>> {
  const run: TaskHandler = async (task, signal) => {
    if (!task.accountId || task.payload.commandId !== task.id)
      throw new TaskError("suggestion_invalid", false);
    const load = async (trx: Knex.Transaction) => {
      signal.throwIfAborted();
      const row = await trx<Row>("import_suggestion_commands")
        .where({ id: task.id })
        .first();
      const lease = await trx("background_tasks")
        .where({
          id: task.id,
          kind: "import_suggestion",
          status: "running",
          leaseId: task.leaseId,
        })
        .where("leaseUntil", ">", trx.raw("clock_timestamp()"))
        .forUpdate()
        .first();
      if (!row || !lease) throw new TaskError("suggestion_cancelled", false);
      return row;
    };
    const row = await tenant(service.db, task.accountId, async (trx) => {
      const row = await load(trx);
      if (terminal(row.status)) return null;
      if (!(await valid(trx, row, service))) {
        await stop(trx, row, "cancelled");
        return null;
      }
      if (row.providerStartedAt) {
        await stop(trx, row, "uncertain");
        return null;
      }
      await trx("import_suggestion_commands")
        .where({ id: row.id })
        .update({ status: "processing" });
      return row;
    });
    if (!row) return { complete: true };
    const account = await tenant(service.db, task.accountId, (trx) =>
      trx("accounts").where({ id: task.accountId }).first("clerkSubject"),
    );
    if (!account) {
      await tenant(service.db, task.accountId, (trx) =>
        stop(trx, row, "cancelled"),
      );
      return { complete: true };
    }
    const principal = {
      ...sessionPrincipal(task.accountId, account.clerkSubject),
      ...(row.sessionId ? { sessionId: row.sessionId } : {}),
      sessionExpiresAt: new Date(row.expiresAt).getTime(),
    };
    const guard = async (trx: Knex.Transaction) => {
      const current = await load(trx);
      if (terminal(current.status) || !(await valid(trx, current, service)))
        throw new TaskError("suggestion_cancelled", false);
    };
    const scoped = service.forBackgroundTask(guard);
    try {
      await new DocumentImports(scoped).suggest(
        principal,
        row.batchId,
        { id: row.id, expectedVersion: row.expectedVersion },
        signal,
        {
          operationId: operation(row.id),
          beforeAttempt: () =>
            scoped.access(principal, "admin", async ({ trx }) => {
              await trx("import_suggestion_commands")
                .where({ id: row.id })
                .whereNull("providerStartedAt")
                .update({ providerStartedAt: trx.fn.now() });
            }),
          published: async (trx) => {
            await trx("import_suggestion_commands")
              .where({ id: row.id })
              .update({ status: "completed", sessionId: null });
          },
        },
      );
      return { complete: true };
    } catch (error) {
      await tenant(service.db, task.accountId, async (trx) => {
        const current = await load(trx).catch(() => null);
        if (!current || terminal(current.status)) return;
        const allowed = await valid(trx, current, service);
        const retry =
          allowed &&
          error instanceof InferenceError &&
          error.retryable &&
          error.failure?.acceptance === "rejected";
        await trx("import_suggestion_commands")
          .where({ id: row.id })
          .update({
            status: !allowed
              ? "cancelled"
              : retry
                ? "backoff"
                : current.providerStartedAt &&
                    !(
                      error instanceof InferenceError &&
                      error.failure?.acceptance === "rejected"
                    )
                  ? "uncertain"
                  : "failed",
            ...(retry ? { providerStartedAt: null } : { sessionId: null }),
          });
      });
      if (
        error instanceof InferenceError &&
        error.retryable &&
        error.failure?.acceptance === "rejected"
      )
        throw new TaskError("suggestion_retry", true);
      throw new TaskError("suggestion_stopped", false);
    }
  };
  return { import_suggestion: run };
}
