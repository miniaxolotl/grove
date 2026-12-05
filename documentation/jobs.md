# Durable background work

Migration **014** adds `background_tasks` for exports, cleanup, model backfills,
imports and connector sync. Inference keeps `jobs`; email keeps its outbox.
PostgreSQL owns eligibility, checkpoints, retries and leases.

Migration **033** adds [exact AI-work caching](ai-caching.md). Enrichment jobs can
reuse unchanged text/configuration artifacts without another provider reservation,
but still publish only to the current note version under the current preference,
profile, source and lease guards. Classification also fences candidate versions.
Cache eviction/expiry never deletes retained authored records. Account/retention
tasks remove derived cache/backoff rows in bounded existing checkpoint stages;
restore/model reset clears them and invalidates older processing generations.

## Capacity and recovery

| Lane        | Worker capacity             | Work                                                                                                    |
| ----------- | --------------------------- | ------------------------------------------------------------------------------------------------------- |
| indexing    | `INDEXING_CONCURRENCY=2`    | Embeddings                                                                                              |
| enrichment  | `AI_CONCURRENCY=4`          | Classification, organization, relationships, briefs, sentence tools, import suggestions and Ask replies |
| email       | `EMAIL_CONCURRENCY=1`       | Transactional mail                                                                                      |
| maintenance | `MAINTENANCE_CONCURRENCY=1` | Account, retention and artifact cleanup                                                                 |
| bulk        | `BULK_CONCURRENCY=1`        | Exports, imports, backfills and sync                                                                    |

`WORKER_LANES` selects comma-separated lanes for a replica; zero capacity disables
an optional lane. Broker and polling consumers share each replica's capacity gates.
`JOB_ACCOUNT_CONCURRENCY=2` caps inference per account/lane across replicas;
`JOB_PROVIDER_CONCURRENCY=8` caps each inference lane across the installation.
These reservations cover background inference; interactive admission is separate.
Configured Cloud additionally shares **two generation-call slots/account** across
interactive requests and every worker lane/replica. Slots use 120-second leases,
renew every 30 seconds and release on completion/failure/cancellation; expired
leases recover after a crash. This does not expand provider-wide capacity.
Bulk/maintenance allow one task per account/lane; email allows one per account.
Least-recently-claimed accounts and bounded dispatch batches spread work fairly.

Enrichment rotates between memory jobs and background writing tasks during database
fallback and dispatches both sources through the same capacity pool. Both claim paths
count their combined active account/lane leases; writing does not add a second provider
budget. See [sentence tools](browser-extension.md#writing-work-and-temporary-data) for
consent, encrypted retention, cancellation and uncertain-provider behavior.

Metadata-only `import_suggestion` (058), `conversation_turn` (059) and `ask_answer`
(060) task payloads use this same enrichment pool/outbox. Request handlers acknowledge durable admission, not
generation completion; observation never runs work. Reclaimed dispatched commands
preserve uncertainty rather than automatically resending private input. See
[import suggestions](imports.md#api), [Ask turns](ask-tools.md#data-and-api) and
[temporary answers](ask-tools.md#stateless-answer-api) for
session/source/lease checks, expiry, cancellation and forward migration gates.

Claims have random fencing tokens and 120-second leases. Tasks and inference renew
every 30 seconds. Business writes and checkpoints commit together. Model switches
advance an epoch and enqueue one backfill; superseded epochs cannot publish.
Backfills scan at most 250 notes per checkpoint (worker default 100), exports/cleanup
use 100 records, and imports 10. Five consecutive failures exhaust a task; successful
checkpoints reset the budget. Exponential retries include jitter. Task attempts have
a 15-minute ceiling to accommodate streaming artifact assembly.

A retention checkpoint clears at most 20 expired import batches and 25 expired
chat uploads. A full page keeps the task pending for another claim. The queue
tests cover both backlogs draining without a second scheduler pass.

The [action allowances](billing.md#library-and-user-actions) are distinct from these
provider attempts. Monthly-exhausted organization jobs defer to the actual UTC
month boundary without consuming a failure attempt; temporary account generation
saturation retries shortly. Indexed source notes remain saved. On-demand assistance
and summary fragments share their request reservation; valid cached fragments do
not each consume another action. API and worker require matching action policies.

SIGTERM stops admission, drains work and requests cancellation after 25 seconds.
Unresponsive providers cause an exit at 35 seconds; allow at least 40 seconds of
shutdown grace. Leases recover interrupted processes. Inspect
`queue_status` for per-lane pending/running/failed counts and oldest due age. Logs
contain no payloads. Operators can inspect error codes/checkpoints in PostgreSQL.
After resolving a terminal maintenance failure, resume it with `status='pending',
failures=0, due_at=now(), error_code=NULL, finished_at=NULL` and cleared lease/dispatch
fields. Preserve its cursor; never reset a running task's fencing token.

## Broker rollout

Worker-only `AMQP_URL` selects RabbitMQ and requires TLS. Disposable broker tests
connect directly through `TEST_AMQP_URL`.
`grove.jobs.v2.<lane>` queues carry only `{kind,id}`. Atomic dispatch reservations
expire after 30 seconds; publisher confirms and failures are token fenced.
A 15-second redispatch window recovers lost messages. Retries remain in PostgreSQL.
Each queue holds at most 10,000 messages with a one-hour TTL and reject-publish
overflow. The worker reconnects and uses database polling during broker outages.

`WORKER_LEGACY_QUEUE=true` drains `grove.jobs.v1` through the same capacity gates.
Stop old workers before 014 rollout. Disable the legacy consumer after draining;
retire the old queue only through a separate operator action.

## Exports and storage

Settings → Your data and Notebook options → Export notebook prepare background
exports. Notebook exports default to direct notes; sub-notebooks are opt-in.
Progress, cancel, retry and download survive navigation. If export status cannot
load, reload it before starting another export. Stable request UUIDs make
lost create responses safe to retry. Typed NDJSON records include `notebook`, `note`,
`revision`, `conversation`, `turn`, `note_relationship`, `notebook_relationship`,
`notebook_checkpoint`, `notebook_visit`, `assistance_review` and
`assistance_operation`. Notebook exports omit conversations and account-wide
assistance reviews/operations. `comment_thread` and `comment_message` records
include live discussions only for notes in the export scope. Updating a discussion
invalidates an older export without creating a note revision. Plain Markdown
downloads do not include comments.

Default v2 exports contain structured records. With `includeMedia:true`, v3 adds
checksummed original-media metadata and bounded base64 chunks for authorized
current/history bindings; see [media exports and recovery](media.md#exports-and-recovery).
Source bytes live in a separate durable store. Do not store authored media in the
expiring export bucket.

Workers page source records into private parts, then stream final assembly.
Buffers are bounded by a 100-record page; S3 assembly uses two 5 MiB buffers.
A source-change counter fences every page and final publication. Concurrent edits
or deletion invalidate an export; Retry prepares a fresh copy. This avoids holding
a database snapshot for the whole job. Deleted records are excluded. Downloads
expire after one day.

With export-ready email enabled, a completed account or notebook export sends
one notice for that preparation. **View export** opens the exact task in
Settings → Your data, even after it leaves recent history. Sign in with the
requesting account, then choose **Download export**. Opening the link does not
download or prepare a file. If the file expired or the notes changed, choose
**Prepare a fresh export** to retry the same scope. The notice shows the actual
expiry; it contains no notebook name, attachment or storage URL.

For operators: apply `20261119_046_export_ready_email` and deploy compatible
workers and website before enabling `EMAIL_EXPORT_READY_ENABLED=true` on bulk
and email workers (default: false). Only the sending worker needs sender
credentials. No backfill runs.
The fenced final checkpoint commits the result and outbox row together. A new
preparation of the same task has a distinct event; delivery retries reuse the
existing event. Before sending, the worker rechecks the active owner, exact
preparation, source version and expiry against the download predicate. See
[transactional email](background-services.md) for sender setup and rollout.

Configure the **same store** on API and workers:

- Self-hosting defaults to `EXPORT_STORAGE=local`, `EXPORT_DIRECTORY=./data/exports`.
  Compose mounts a shared persistent `exports` volume at `/app/data/exports`.
  Multiple hosts need a shared filesystem or S3.
- Cloud defaults to `disabled`. Set `EXPORT_STORAGE=s3`, `EXPORT_S3_BUCKET`,
  `EXPORT_S3_REGION`, `EXPORT_S3_ACCESS_KEY_ID`, `EXPORT_S3_SECRET_ACCESS_KEY`.
  Compatible stores also support `EXPORT_S3_ENDPOINT` and `EXPORT_S3_PATH_STYLE=true`.
- Keep the bucket private. Grant bucket HEAD/list and object get/put/delete plus
  multipart upload/abort under `exports/`; use HTTPS outside local tests. Configure
  bucket lifecycle to expire this prefix and abort incomplete multipart uploads
  after one day. Storage provisioning is an explicit operator action.

Read-aloud audio also uses this store, under `narration/` with get/put/delete
permission and **no age-based bucket expiry**. Its matching-text lifetime and
seven-day stale grace are managed by the application, independently of one-day
exports and legacy `speech/` objects. See [speech retention](speech.md#temporary-output-and-recovery).

Readiness validates configured storage. Downloads are session-owner-only,
`private, no-store` streams through API/BFF, with authorization rechecked during
long transfers. No public object URLs or credentials reach the browser.
Downloads use the API's interactive admission lane and deadline; interrupted
transfers fail the response, stop storage reads and release their permit. Rechecks
share the original request's account quota reservation. Task creation/status/control
use ordinary HTTP admission; worker checkpoints do not consume request quota.
`artifact_cleanup` removes expired tracked parts and abandoned objects; provider
lifecycle covers process crashes during multipart requests. Tracked expiry also
removes local `.partial` files left by terminated processes.

### API

Session-owner routes:

- `POST /v1/exports`: `{id, projectId?, includeDescendants?: false}` →202/task.
- Add `includeMedia: true` for checksummed original-media v3 exports; omitted/false
  keeps the compatible structured v2 format.
- `GET /v1/tasks[?projectId=UUID]`: latest 10 user jobs; `GET /v1/tasks/:id`.
- `POST /v1/tasks/:id/cancel` or `/retry`: resume or stop durable work.
- `GET /v1/tasks/:id/download`: current unexpired export only.

Task responses expose status/counts/timestamps and sanitized errors, never payloads,
storage keys or connector credentials. `GET /v1/account/export` now returns 410;
clients must create an export and wait for its download. Queue admission limits
each account to 20 outstanding user jobs and one active export.

## Imports and connectors

The workspace also supports reviewed [Markdown/text/PDF/DOCX uploads](imports.md) through
`/v1/import-batches`. `document_prepare` and `document_import` use the bulk lane,
bounded source staging, server-side review plans and owner-only progress/retry.
Preparation creates no notes; confirmed Apply uses ordinary note/notebook writes.
The existing record API below remains compatible and separate.

Ask attachments use `conversation_document` in the bulk lane, not an expiring import
batch or a hidden saved note. Upload enqueues extraction; explicit acceptance retains
private originals before Send/save. Failed worker tasks can retry only while the
file is still pending, unexpired and attached. Format errors need a corrected file;
removal/cancellation immediately clears unaccepted staging and excerpts. See the
[chat document contract](imports.md#ask-about-documents-first).

Session owners can `POST /v1/imports` with `{id,source,records}`. Each record has
`sourceId`, `content` and optional `projectId`; send at most 100 records and 128 KiB per
request. Split larger inputs into requests with distinct stable UUIDs. Each task
commits 10 records and its cursor together. Source IDs deduplicate retries; updates
retain normal revisions. Divergent local edits fail with `import_conflict`; remote
updates cannot revive a locally deleted note.

`ConnectorAdapter.page()` returns a bounded page, opaque cursor, completion flag
and optional retry delay. Register adapters with `importHandlers` and enqueue using
`enqueueConnectorSync` inside a tenant transaction. Resolve credentials inside the
adapter. Source mappings and checkpoints commit with ordinary memory writes and
their task lease. This feature configures no third-party connector.

## Retained deletion

Notes, revisions, notebooks, conversations and connection records are soft deleted.
Restrictive RLS hides tombstones and dependent history; public readers filter them
explicitly. Authored records have no automatic physical-purge deadline. Derived
vectors, expired export files and operational scratch may be removed. Account
deletion revokes access immediately; cleanup progresses independently of identity
provider outages. Recovery replays tombstones and invalidates restored tasks and
downloads without erasing retained authored records.

### Account deletion receipts

When enabled, a confirmed request in Settings can produce one email acknowledging
that access ended. No email confirmation is needed. The API checks the signed-in
owner's verified primary Clerk address before the deletion transaction, with a
1.2-second lookup limit. If lookup or staging fails, deletion still proceeds.
Clerk-initiated cleanup does not create a receipt. A receipt never announces
physical erasure or requires the owner to sign back in.

Migration `047` creates a separate tenant-scoped receipt table. The API can
insert encrypted snapshots, but cannot read them back. Only this receipt type
can be dispatched or claimed for a deleting/deleted account; ordinary mail
requires an active account. The existing email lane carries opaque IDs and
uses the same worker capacity with or without the broker. A receipt retries at
most five times within 23 hours; a changed payload stops retries. `accepted_at`
means Resend accepted the request, not that it reached the inbox. Operators can
inspect `attempts`, `due_at`, `accepted_at`, `failed_at` and `error_code` without
selecting `snapshot`.

**Enablement and custody.** Apply `046` and `047` first. Keep
`EMAIL_DELETION_RECEIPT_ENABLED=false` until sender verification, tracking
settings, support monitoring and backup retention have been reviewed. Store a
fresh 32-byte random hex `DELETION_RECEIPT_KEY` in the API/worker secret store,
separate from database credentials, backups and other encryption keys. Restrict
key access to those processes and authorized operators. AES-256-GCM binds the
snapshot to the receipt, account and purpose. Configure all workers consistently,
enable consumers before the API producer, and keep the Resend key worker-only.

The worker clears the ciphertext and retry fingerprint on acceptance or terminal
failure. At 23 hours the receipt is no longer claimable; an independent worker
sweep clears expired snapshots even with sending disabled. Keep a worker running
for erasure; an outage delays the physical cleanup until it resumes. To pause or
rotate, disable production of receipts first, pause all receipt workers and let
the disabled worker sweep discard pending rows before removing/replacing the key.
Check for zero rows with `snapshot IS NOT NULL`; restarting must not release a
backlog. Logical backups, WAL and physical snapshots may retain ciphertext until
their own retention period ends. Keep keys out of those archives and reconcile
any offline restore before starting workers: recovery discards the entire receipt
table's contents and never copies snapshots from authority.

## Local capacity evidence

On Node 24/PostgreSQL 17, a synthetic 1,000-note/2,000-record export completed in 742 ms
while foreground account reads continued. Largest serialized page was 623,300 bytes;
observed RSS growth was 34.7 MiB. Read p95 was 16.5 ms before and 14.3 ms during this run.
This is a local regression fixture, not a hosted throughput guarantee. Reproduce
with the final test in `tests/src/queue.test.ts`; it asserts page bounds and complete
output rather than machine-specific timing thresholds.

## Rollout and verification

Apply `20261022_014_queue_processing` after 013 with the
[owner procedure](operations/schema.md), then deploy compatible API/worker before
website. Drain old writers and v1 deliveries before disabling `WORKER_LEGACY_QUEUE`;
retiring queues is a separate operator action. Configure shared private artifact
storage and verify readiness before enabling cloud exports. Keep additive schema,
tombstones and source data on rollback. Recovery cancels old leases/downloads and
replays current privacy decisions before traffic.

`queue.test.ts`, `queue-migration.test.ts`, `broker.test.ts`, `worker.test.ts`,
artifact and recovery cases cover populated preservation, fair claims, quotas,
leases, publisher/retry fencing, broker fallback and two real worker processes
draining on SIGTERM. Browser `exports.spec.ts` covers retry identity, scope,
cancel/retry, actual downloads and desktop/phone accessibility. Optional broker/S3
services are explicit skips when absent; see [test setup](development/testing.md).
Local draining and bounded export measurements are not hosted continuity/throughput
acceptance.
