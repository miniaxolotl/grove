import knex from "knex";
import { Model, knexSnakeCaseMappers } from "objection";
import type { Knex } from "knex";
import { migrationSource } from "./migrations.ts";
import { databaseSignal } from "./context.ts";

export { migrationSource };
export { databaseSignal, withDatabaseSignal } from "./context.ts";
export type { Knex };
export type { QueryBuilder } from "objection";
const statementTimeouts = new WeakMap<Knex, number>();

export function createDatabase(
  url: string,
  options: {
    ssl?: boolean;
    max?: number;
    acquireTimeoutMs?: number;
    statementTimeoutMs?: number;
    log?: Knex.Config["log"];
  } = {},
) {
  const db = knex({
    client: "pg",
    connection: {
      connectionString: url,
      ssl: options.ssl ? { rejectUnauthorized: true } : undefined,
      connectionTimeoutMillis: options.acquireTimeoutMs ?? 10000,
      statement_timeout: options.statementTimeoutMs,
      application_name: "grove",
    },
    pool: { min: 0, max: options.max ?? 8 },
    acquireConnectionTimeout: options.acquireTimeoutMs ?? 10000,
    ...knexSnakeCaseMappers(),
    migrations: { migrationSource },
    log: options.log,
  });
  statementTimeouts.set(db, options.statementTimeoutMs ?? 10000);
  return db;
}

export const closeDatabase = (db: Knex) => db.destroy();

/** Knex's postProcessResponse maps query-builder rows, not pg's raw result wrapper. */
export function camelRows<T>(result: { rows: Record<string, unknown>[] }): T[] {
  return result.rows.map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key.replace(/_([a-z])/g, (_match, letter: string) =>
            letter.toUpperCase(),
          ),
          value,
        ]),
      ) as T,
  );
}

export async function tenant<T>(
  db: Knex,
  accountId: string,
  run: (trx: Knex.Transaction) => Promise<T>,
): Promise<T> {
  const signal = databaseSignal();
  signal?.throwIfAborted();
  return db.transaction(async (trx) => {
    signal?.throwIfAborted();
    await trx.raw(
      "SELECT set_config('grove.account_id', ?, true), set_config('statement_timeout', ?, true)",
      [accountId, String(statementTimeouts.get(db) ?? 10000)],
    );
    const result = await run(trx);
    // An aborted save must roll back, including when cancellation arrived during SQL.
    signal?.throwIfAborted();
    return result;
  });
}

export async function probeDatabase(db: Knex) {
  const { rows } = await db.raw(
    "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
  );
  const owner = await db.raw(
    "SELECT 1 FROM pg_tables WHERE tablename = 'memories' AND tableowner = current_user",
  );
  if (rows[0]?.rolsuper || rows[0]?.rolbypassrls || owner.rows.length) {
    throw new Error(
      "Grove requires a non-owner, non-bypass database runtime role",
    );
  }
  await db.raw(
    "SELECT content_version, ask_enabled, export_version, filing_enabled, change_token, admin_suspended FROM accounts LIMIT 0",
  );
  await db.raw("SELECT id, lane, lease_id FROM background_tasks LIMIT 0");
  await db.raw("SELECT status, archive_operation_id FROM projects LIMIT 0");
  await db.raw("SELECT duration_ms FROM speech_usage LIMIT 0");
  await db.raw("SELECT archive_operation_id FROM memories LIMIT 0");
  await db.raw("SELECT context FROM conversation_turns LIMIT 0");
  await db.raw(
    "SELECT tools, tools_version, documents_version FROM conversations LIMIT 0",
  );
  await db.raw(
    "SELECT id, accepted, removed_at FROM conversation_documents LIMIT 0",
  );
  await db.raw("SELECT units FROM action_usage LIMIT 0");
  await db.raw("SELECT key, lease_id FROM ai_cache LIMIT 0");
  const versions = await db.raw(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
  );
  if (!versions.rows[0]) throw new Error("The vector extension is required");
  const search = await db.raw(
    "SELECT 1 FROM pg_extension WHERE extname='pg_trgm' AND to_regprocedure('public.grove_search_title(text,text)') IS NOT NULL",
  );
  if (!search.rows.length)
    throw new Error("The search-quality migration (pg_trgm) is required");
  const reports = await db.raw(
    "SELECT to_regprocedure('public.grove_admin_usage_report(date,date,uuid)') IS NOT NULL AS ready",
  );
  if (!reports.rows[0].ready)
    throw new Error("The usage-report migration (034) is required");
  await db.raw("SELECT position FROM projects LIMIT 0");
  await db.raw("SELECT notebook_order_version FROM accounts LIMIT 0");
  await db.raw(
    "SELECT document, change, actor, revision_group FROM memory_revisions LIMIT 0",
  );
  await db.raw("SELECT provenance FROM web_captures LIMIT 0");
  await db.raw("SELECT sentence_rewrites_enabled FROM accounts LIMIT 0");
  await db.raw(
    "SELECT writing_enabled, sharing_enabled FROM connections LIMIT 0",
  );
  await db.raw(
    "SELECT input_ciphertext, result_ciphertext FROM writing_requests LIMIT 0",
  );
  await db.raw("SELECT policy, version FROM writing_consents LIMIT 0");
  await db.raw("SELECT connection_id FROM writing_cancellations LIMIT 0");
  await db.raw(
    "SELECT account_id, local_date, memory_id FROM daily_notes LIMIT 0",
  );
  await db.raw(
    "SELECT scope, version, generation, automatic, revoked_at FROM proofing_consents LIMIT 0",
  );
  await db.raw(
    "SELECT initial_destination FROM document_import_batches LIMIT 0",
  );
  const lifecycle = await db.raw(
    "SELECT to_regprocedure('public.grove_lifecycle_notify(text,text,text,text,text,bigint,boolean)') IS NOT NULL AND to_regprocedure('public.grove_lifecycle_release_approved(text,text)') IS NOT NULL AND to_regprocedure('public.grove_lifecycle_erase(uuid)') IS NOT NULL AS ready",
  );
  if (!lifecycle.rows[0]?.ready)
    throw new Error("The lifecycle migration (048) is required");
  await db.raw(
    "SELECT source_from, source_to FROM memory_embedding_chunks LIMIT 0",
  );
  await db.raw("SELECT note_order_version FROM accounts LIMIT 0");
  await db.raw(
    "SELECT account_id,scope,memory_id,rank FROM note_order_positions LIMIT 0",
  );
  const order = await db.raw(
    "SELECT to_regprocedure('public.grove_note_default_rank(uuid,timestamptz)') IS NOT NULL AS ready",
  );
  if (!order.rows[0]?.ready)
    throw new Error("The note-order migration (051) is required");
  // Shape and grant checks only: readiness must not reserve paid work, expire a
  // lease, publish installation control or run retention.
  await db.raw(
    "SELECT enabled,provider_keys,daily_micros,account_daily_micros,manifest_key,revoked_policy_revisions FROM routing_control LIMIT 0",
  );
  await db.raw(
    "SELECT account_id,key,snapshot,operation_kind,max_attempts,max_quality_escalations,max_budget_micros,deadline,epoch,state FROM routing_operations LIMIT 0",
  );
  await db.raw(
    "SELECT account_id,operation_key,stage,stage_key,manifest_key,outcome,lease_id,lease_until FROM routing_attempts LIMIT 0",
  );
  await db.raw("SELECT routing_identity FROM notebook_summary_work LIMIT 0");
  await db.raw("SELECT routing_identity FROM notebook_summary_nodes LIMIT 0");
  await db.raw(
    "SELECT id,batch_id,session_id,profile,epoch,provider_started_at,expires_at FROM import_suggestion_commands LIMIT 0",
  );
  await db.raw(
    "SELECT id,conversation_id,session_id,profile,epoch,provider_started_at,expires_at FROM conversation_commands LIMIT 0",
  );
  await db.raw(
    "SELECT id,conversation_id FROM conversation_command_cancellations LIMIT 0",
  );
  await db.raw(
    "SELECT id,actor,principal_identity,grant_hash,input_ciphertext,result_ciphertext,expires_at FROM ask_commands LIMIT 0",
  );
  await db.raw("SELECT id,actor FROM ask_cancellations LIMIT 0");
  const sessions = await db.raw(
    "SELECT has_function_privilege(current_user,'public.grove_session_revoked(text)','EXECUTE') AS allowed",
  );
  if (!sessions.rows[0].allowed)
    throw new Error("worker_session_revocation_grant");
  const routing = await db.raw(`SELECT
    has_function_privilege(current_user,'public.grove_routing_healthy(text,text)','EXECUTE') AND
    has_function_privilege(current_user,'public.grove_routing_expire(text)','EXECUTE') AND
    has_function_privilege(current_user,'public.grove_routing_reserve(text,jsonb)','EXECUTE') AND
    has_function_privilege(current_user,'public.grove_routing_settle(uuid,uuid,jsonb)','EXECUTE') AND
    (NOT pg_has_role(current_user,'grove_worker','MEMBER') OR
      has_function_privilege(current_user,'public.grove_routing_cleanup(boolean)','EXECUTE')) AS ready`);
  if (!routing.rows[0]?.ready)
    throw new Error("The routing schema and runtime grants are required");
  await db.raw(
    "SELECT mapped_version, range_start, range_end FROM note_comment_threads LIMIT 0",
  );
  await db.raw("SELECT thread_id, body FROM note_comment_messages LIMIT 0");
  await db.raw("SELECT permission FROM public_shares LIMIT 0");
}

/** Explicit transaction binding; no module-global connection or tenant state. */
export class MemoryModel extends Model {
  static tableName = "memories";
  id!: string;
  accountId!: string;
  projectId!: string | null;
  content!: string;
  kind!: "preference" | "fact" | "decision" | "solution" | "handoff";
  autoKind!: boolean;
  status!: "active" | "archived";
  version!: number;
  source!: {
    agent:
      | "website"
      | "opencode"
      | "claude"
      | "codex"
      | "cli"
      | "import"
      | "api";
    session?: string;
    verification?: string;
  };
  taskId!: string | null;
  retentionDays!: number | null;
  expiresAt!: Date | null;
  purgeAt!: Date | null;
  createdAt!: Date;
  updatedAt!: Date;
  static jsonAttributes = ["source"];
}
