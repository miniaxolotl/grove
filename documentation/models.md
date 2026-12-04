# Models and organized memory

The [5 November AI investigation](evaluations/ai-services-2026-11-05.md) records
fresh bounded live-model/research checks, exact-cache reuse and durable edit-job
coalescing. It also identifies the pre-index retrieval gap and unverified speech/
production UI coverage; configured provider presence is not acceptance.

Configured Cloud also applies separate [Free/Pro user-action allowances](billing.md#library-and-user-actions).
One fresh Ask reply can make several generation calls but consumes one reply action;
its internal retrieval does not additionally consume an agent recall action.
An exact fully cached new request uses 0.2 of its own feature allowance; same-result
reopen/replay stays free. [AI caching](ai-caching.md) explains source guards,
configuration identities, short-lived research, coalescing and request provenance.
Organization coalesces authored content changes and shares one reservation across
enabled enrichment features. Monthly exhaustion pauses eligible enrichment rather
than rejecting a saved note. Existing provider-attempt limits remain independent.

Grove separates three text roles. Self-hosted installations can configure each role;
Grove Cloud uses deployment-managed providers:

| Role       | Cloud provider / model              | Behavior                                                                                 |
| ---------- | ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Embedding  | DeepInfra `Qwen/Qwen3-Embedding-8B` | Full **4,096 dimensions**, L2 normalized; query instruction prefix, unprefixed documents |
| Decision   | DeepInfra `Cloudflare/clef-flash`   | System One fixed choices for kind, topic, salience and candidate relationships           |
| Generation | MiniMax `MiniMax-M3.1-Flash`        | Low reasoning effort, 4,096 maximum completion tokens; validated structured results      |

DeepInfra receives query/document text for embedding and source/candidate text for
classification. MiniMax receives bounded source text for organization, relationships, summaries,
and Ask Grove conversations (including up to eight preceding completed turns).

Document chats additionally supply at most12 private extracted passages/24,000
characters, separate from saved-note evidence. Uploads are never instructions or
implicit library notes. Exact chunk/version quotations are validated; partial
coverage is disclosed rather than called a complete read. History and account
exports mask revoked document evidence, and accepted-source changes invalidate
export snapshots. Source/profile/settings changes fence answers and unapplied
document-derived previews. Document turns suppress external research server-side;
deterministic full-text import remains available without generation. See
[documents in Ask](imports.md#ask-about-documents-first).
Optional [speech](speech.md) uses separate OpenAI whisper-1/tts-1 adapters and
independent account controls (transcription off, Read aloud on for new accounts);
it does not reuse a text role's provider.
Cloud credentials are server-only. Use standard pay-as-you-go MiniMax API keys for
the public service; a MiniMax coding subscription has separate eligibility and usage
windows ([provider guidance](https://platform.minimax.io/docs/m-plan/usage-rules)).

## Routing policy and admission foundation

Ordinary account settings show feature choices and availability, not backend model
names, providers, routing, token budgets or reasoning controls. Even a direct link
to provider settings shows those account preferences unless the current user has
installation-edit authority. Technical controls remain in that authorized operator
surface; essential privacy disclosures stay available separately.

Automatic generation routing is **disabled by default**. The runtime and note
title/tag, brief, notebook summary, assistance, relationship and writing workers
support admitted routing. Import organization, stateful Ask turns and stateless
Ask answers are accepted as durable worker work.
Cloud and self-hosted installations without an enabled routing
policy retain the single generation provider above. An enabled policy cannot enter
that legacy constructor: it requires the admitted runtime path. The separate
[speech cutover](speech.md#provider-and-privacy-contract) retires MiniMax synthesis,
not MiniMax generation.

`generationRoutingPolicySchema` in `lib/shared/src/model-routing.ts` defines exactly
four candidate identities: Llama 3.1 8B, Tencent HY4 Flash, Inkling 2 Mini and MiniMax
M3.1 Flash. It validates a policy revision, per-model preference weights, effort
defaults/ceilings, output bounds and optional task overrides. Preference weights are
tie-breakers, not traffic percentages. The disabled defaults are proposals for
qualification, not approved quality or spending targets.

`selectGenerationRoute` in `@lib/ai` is a pure, no-network selection helper. It needs
trusted server-side assessments matching the task, complexity and policy revision,
with explicit provider approval, qualification, credentials/health, endpoint limits,
verified effort/format support, expected accepted-result cost and conservative
attempt cost/time estimates. Estimates must cover the request's input, media,
resolved effort and output reserve. Unknown limits/costs fail closed. Assessments
are not accepted client/agent parameters or evidence of live provider health.

Selection ranks task suitability, expected total cost per accepted result, higher
preference and stable candidate identity. MiniMax additionally requires a bounded
capability/quality exception or an otherwise-qualified ordinary route blocked by
provider availability. A shared DeepInfra block excludes its three candidates;
switching between them is not independent-provider recovery. Qualification and
overall budget/deadline limits still apply to MiniMax.

Reasoning configuration vocabulary is separate from endpoint qualification. Llama
has no dedicated effort control; HY4's qualified `none` means Off, while Inkling's
`none` still reasons and MiniMax has no Off option. Each selected level must appear
in the endpoint assessment; defaults/overrides cannot exceed the saved ceiling.
Automatic increases require explicit permission and a covering cost reserve. The
existing global `omit` option must not be presented as universal reasoning Off.

The self-hosted settings API can prepare a disabled `generation.routing` policy
under the existing configured session-administrator grant. Saves retain encrypted
storage, mask credentials, allocate policy revisions server-side, audit only the
policy and a hashed actor reference, and preserve optimistic installation versions.
An older client omitting the field cannot silently remove a saved policy. Policy-
only changes do not invoke installation-wide reprocessing. Unqualified activation
is rejected atomically. Cloud continues to ignore database overrides and accepts
the bounded `GENERATION_ROUTING_MANIFEST` only from deployment configuration; it
does not grant ordinary accounts installation editing authority.

Ask Grove offers **Quick**, **Balanced** and **Thorough** beside the question.
Balanced preserves configured defaults. Quick chooses the lowest qualified effort;
Thorough chooses the highest qualified effort within saved ceilings and permission
for increases. Neither widens task qualification, output, spending, attempts or time
limits. Quick is not a promise to disable reasoning. Where no dedicated control is
supported, the choice guides concise versus careful evidence coverage without
inventing a provider parameter. Legacy configured effort controls map to low/high
for Quick/Thorough; `omit` remains omitted. Evidence and response limits still apply.

The accepted choice is retained with the turn and pinned routing snapshot, shared
by planning and replies, separated in caches and preserved on retry/source refresh.
Older requests without a choice retain their fingerprints and configured defaults.
Forward migration **061 `20261201_061_ask_effort`** adds a nullable semantic choice
to retained turns; apply it before incompatible API/worker rollout. It changes no
existing choices. Test durable acceptance/replay, cache separation, effort ceilings
and the four-width composer/recovery journey; provider-quality acceptance is separate.

Configured self-hosted administrators can prepare routing under **Model providers
→ Writing and connections → Model preferences**. Controls include candidate
inclusion, tie-break preference, output ceilings and optional per-task output limits.
Settings has no reasoning/effort selectors. Saves preserve existing server-managed
effort defaults, ceilings, adaptive permission and task overrides. Output ceilings
include reasoning tokens. These controls do not create endpoint qualification or
approve provider spending.

Save and Discard share the existing installation form. Failed saves retain the
draft; a detected version conflict keeps edits visible, prevents a stale resubmit,
and leaves Discard available to load the latest saved settings. Refresh does not
replace a dirty draft. Invalid fields open their enclosing disclosures before
receiving focus. Cloud remains deployment-managed/read-only. See the historical scoped
[routing controls browser evidence](design/screenshots/ai-settings/README.md#routing-and-reasoning-controls).

A selection result alone is **not dispatch admission**. The internal
`createRoutedGenerationProvider` harness pairs selection with `RoutingLedger` and
an operator-only, strictly validated `generationRoutingManifestSchema`: explicit
task/difficulty/policy qualification, supported effort/format, measured suitability,
finite latency, rate assumptions and operation/account/installation bounds. No
qualification, funding or privacy approval is inferred from the catalog or a key.
Only text is dispatched; catalog vision/video metadata does not enable uploads.

Forward migration **055 `20261130_055_routing_ledger`** adds tenant-isolated
metadata-only operations/attempts, private credential-domain circuits and global
usage counters. It defaults to stopped with zero spending limits. Operations pin
their policy, qualification manifest, aggregate attempt/quality/money bounds and
deadline; current installation limits can only tighten that admission.
Admission and final authorization waits consume that same deadline. Expired work
cannot start a provider request; cancellation uses only the time remaining after
those checks, never a fresh copy of the earlier budget. Source
text, prompts, credentials, upstream errors and hidden reasoning are not ledger
fields. Known reported usage settles the reservation; missing/partial usage keeps
it. Reasoning tokens are a subset of reported completion, not an extra charge.

Worker replicas read the API-published revoked-policy list and hashed credential
domains during admission and final send checks. A stale process cannot keep using
an earlier environment snapshot after that publication changes. Policy is checked
again after final source authorization, before handing source text to the provider.

Concurrent reservations are serialized before remote I/O, without holding a SQL
transaction over a request. Credit/authentication failures block every candidate
on that credential domain until explicit recovery or key rotation; endpoint rate
pressure leaves siblings eligible. Recovery permits one leased probe. A stale
success cannot clear a newer credit circuit. Refusals and unknown validator
failures are terminal. One bounded schema-quality escalation and eligible rejected
transport fallback share the operation's limits. Every additional send requires
the caller's existing attempt-admission hook and rechecks authorization. Unknown
provider acceptance stops replay and retains spending. A successful stage whose
publication was lost requires reconciliation, not another blind paid call.

Installation daily totals survive tenant-ledger erasure. Source/profile/lease
guards fence publication in the connected worker callsites. The internal routing
harness alone does not acknowledge a durable command or publish an effect.
Existing deterministic imports and lexical embedding-outage degradation remain
intact. No live provider or production migration acceptance is implied.

Forward migration **056 `20261130_056_routing_stages`** separates task identity from
a bounded checkpoint key. Multiple checkpoints share the same operation budget,
attempt/quality allowance and deadline. Existing attempts keep their default
checkpoint and replay guards. Compatible policy changes preserve worker profiles;
new result-cache keys include policy/qualification identity, while an already-open
operation retains its pinned identity. Revoked policies cannot reuse those caches.

Only the API publishes desired installation admission at startup or with an
authorized settings commit. Workers refresh providers without publishing control.
Credential/qualification fingerprints and explicit policy revocations fence stale
admission and successful-result publication in PostgreSQL, preserving accepted
costs. Connection failures never invoke legacy generation as a fallback.

Existing retention workers compact operation metadata after 30 days past its
deadline, deleting attempts and policy snapshots but retaining a stopped replay
tombstone. Account-erasure workers remove the scoped ledger and account counters,
never the installation's paid/uncertain totals. Erasure is refused for active
accounts and cannot be invoked by the API role. Note title/tag cache work uses
policy-aware identities and rechecks current source, profile, feature and lease
before each send; additional sends consume the existing inference request limit.
Writing-preview workers also supply their durable request identity and recheck
the current task lease, account access, connection grant, consent, profile and
expiry before every routed send. Selection-only output validation occurs before
the routed attempt can settle successfully. Cancellation still cannot recall
content already accepted by a provider.

API/worker startup and release preflight require the routing checkpoint/revocation
schema and executable admission grants, even while routing is disabled. The worker
also requires its retention grant. Readiness uses read-only shape/catalog checks;
it never reserves an attempt, publishes control or invokes cleanup. The historical
048→053 online-rollout fixture checks only its reviewed batch, not current-runtime
readiness. Unreviewed speech/routing cutovers still require the separate owner
migration procedure; the online allowlist is not expanded by these checks.

Forward migration **057 `20261130_057_routing_worker_bounds`** adds explicitly
bounded multistage worker operations. The manifest may supply `workerLimits` for
`notebook_summary` and `assistance`; neither has an enabled/default allowance.
Their configured bounds must be finite (at most 4,096 attempts and 24 hours), with
one aggregate quality escalation and the same monetary/account/installation caps.
These are hard schema ceilings, not recommended operating limits or funding
approval. Ordinary operations retain the four-attempt/180-second ceiling. Only the
worker role can create extended operations; their task family is checked in SQL.
Individual provider leases remain at most 180 seconds, not the whole job deadline.

Summary partitions/reductions and assistance steps keep distinct checkpoint keys
under one persisted operation. Results are validated against their supplied
evidence before a routed attempt succeeds. Assistance actions, filing, review and
digests, and relationship judgments have separate qualification task identities;
a summary qualification cannot authorize them. Source/profile/lease checks run
again after fallback admission, immediately before transport. Summary refreshes
pin a policy-aware cache identity before generation, retain it across compatible
policy edits and invalidate old-policy fragment caches for a new operation.
Readiness requires the worker-bound and summary-cache schema as well as 056.

`RoutingLedger.openInTransaction` can pin metadata in the same authorized tenant
transaction as a durable command/task insert. It rejects a mismatched tenant and
rolls back with the caller's transaction; it does not reserve provider spend or
execute a command. `GenerationProvider.routingAdmission` returns a validated,
cloned credential-free snapshot for that transaction; acquiring it alone is not
acceptance. [Import suggestions](imports.md#api) and [Ask turns](ask-tools.md#data-and-api)
use this path. [Stateless answers](ask-tools.md#stateless-answer-api) pin their
`ask:<id>` operation alongside encrypted temporary staging and the worker task.

Focused offline verification:

```sh
pnpm exec tsx --test tests/src/model-routing.test.ts tests/src/providers.test.ts
pnpm exec tsx --test tests/src/routing-manifest.test.ts tests/src/routed-adapters.test.ts tests/src/provider-failures.test.ts
# Disposable non-owner PostgreSQL is required for these:
pnpm exec tsx --test tests/src/routing-ledger.test.ts tests/src/routed-generation.test.ts tests/src/routing-stage-migration.test.ts tests/src/routing-settings.test.ts
# Synthetic routing matrix only; no credentials or paid inference:
pnpm exec tsx scripts/testing/routing-evaluation.ts --out=/YOUR/PRIVATE/PATH/routing-contracts.json
```

These synthetic tests establish policy/selection and adapter regression behavior,
not semantic answer quality, funded availability or live failover acceptance. The
offline evaluator covers every task/difficulty across ordinary routing, shared
provider outage, missing credentials, absent qualification, disabled policy and
budget exhaustion. It writes a private JSON report with observed commit/dirty
state, exact expected/actual routes and explicit zero-call/unqualified-quality
markers. Its costs and suitability bands are illustrative fixtures, not measured
provider tariffs or evidence that any endpoint should be activated.

## Self-hosted configuration

The default remains local `Xenova/all-MiniLM-L6-v2` (384 dimensions), with decision
and generation disabled. `EMBEDDING_MODE=disabled` selects text-only retrieval.
Remote outages degrade queries to text search; Grove never substitutes a different
embedding model. Configure API and worker identically.

For an installation-owned settings UI:

```sh
MODEL_ADMIN_SUBJECTS=user_YOUR_CLERK_ID
MODEL_SETTINGS_KEY=REPLACE_WITH_64_HEX_CHARACTERS
```

Generate the encryption key with `openssl rand -hex 32`. Sign in as a listed
administrator and open **Settings → AI & search → Manage model providers**.
Expand the provider you want to edit. These settings apply installation-wide,
not per account. Agent credentials and ordinary website users cannot change them.
Cloud settings are read-only and ignore stored self-hosted overrides.

Settings are AES-256-GCM encrypted in PostgreSQL. The shared encryption key stays
in the API/worker environment; preserve it with backups. Reads return empty key
fields plus `credentials` booleans. A blank submitted key retains the previous key;
`clearKeys` explicitly clears it. Changing a URL requires a newly supplied key or
explicit clearing. Save before running the per-role connection test. The API reloads
settings before requests; workers reload between batches. Updates use `expectedVersion`
to reject stale forms. Environment variables are defaults until a stored configuration
exists. To rotate the encryption key, decrypt/re-encrypt the singleton in an offline
operator procedure; replacing the environment key alone cannot decrypt existing settings.

Environment-only remote example:

```sh
EMBEDDING_MODE=remote
EMBEDDING_URL=https://api.deepinfra.com/v1/openai
EMBEDDING_MODEL=Qwen/Qwen3-Embedding-8B
EMBEDDING_DIMENSIONS=4096
DEEPINFRA_API_KEY=YOUR_SERVER_KEY
DECISION_PROVIDER=system-one
GENERATION_PROVIDER=minimax
MINIMAX_API_KEY=YOUR_SERVER_KEY
```

| Variables                                                                       | Meaning                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EMBEDDING_URL`, `EMBEDDING_MODEL`, `EMBEDDING_API_KEY`, `EMBEDDING_DIMENSIONS` | OpenAI-compatible `/embeddings` endpoint; explicit role key overrides the DeepInfra fallback                                                                                                                                                                                  |
| `EMBEDDING_QUERY_PREFIX`, `EMBEDDING_DOCUMENT_PREFIX`                           | Input formatting; Qwen defaults to `Instruct: Retrieve relevant personal or project memories that answer the query.\nQuery: ` for queries and an empty document prefix                                                                                                        |
| `EMBEDDING_DISTANCE_THRESHOLD`                                                  | Maximum cosine distance; default 0.65 remote / 0.45 local; tune against representative recall examples                                                                                                                                                                        |
| `DECISION_PROVIDER`                                                             | `disabled` or `system-one`                                                                                                                                                                                                                                                    |
| `DECISION_URL`, `DECISION_MODEL`, `DECISION_API_KEY`, `DECISION_PATH`           | Defaults: `https://api.deepinfra.com/v1`, `Cloudflare/clef-flash`, DeepInfra fallback key, `/decisions`; `/systemone` is also supported                                                                                                                                       |
| `GENERATION_PROVIDER`                                                           | `disabled`, `minimax`, or `openai-compatible`                                                                                                                                                                                                                                 |
| `GENERATION_URL`, `GENERATION_MODEL`, `GENERATION_API_KEY`                      | Defaults: `https://api.minimax.io/v1`, `MiniMax-M3.1-Flash`, MiniMax fallback key                                                                                                                                                                                             |
| `GENERATION_OUTPUT_FORMAT`                                                      | `tool` (one `record_result` call), `json-schema`, or `json`                                                                                                                                                                                                                   |
| `GENERATION_REASONING_EFFORT`                                                   | `low`, `medium`, `high`, or `omit` for APIs without this parameter                                                                                                                                                                                                            |
| `GENERATION_MAX_OUTPUT_TOKENS`                                                  | Default 4096; includes reasoning when the provider counts it                                                                                                                                                                                                                  |
| `AI_DAILY_REQUEST_LIMIT`                                                        | Per-account reservation cap across roles in self-hosted/flag-off mode; default 2000. Flagged Cloud uses tier generation budgets and action-covered retrieval budgets, retaining this guard for background indexing/classification and diagnostics; see [billing](billing.md). |
| `AI_CONCURRENCY`                                                                | Worker concurrency per process, default 4; replicas share leases and account quotas                                                                                                                                                                                           |

Compose forwards these options. Export query/document prefix variables before starting
Compose, or configure prefixes through Model settings. API base URLs can point at
local HTTP inference servers; they are trusted installation-admin settings. Keys stay
out of browser bundles, URLs and logs. Generation APIs must support Chat Completions
and the selected structured-output/token parameters.

For cloud set `GROVE_EDITION=cloud`, `DEEPINFRA_API_KEY` and `MINIMAX_API_KEY` on both
components. Missing credentials fail startup. Initial DigitalOcean provisioning sets
this configuration; image-only updates preserve existing variables, so configure
these values explicitly for an existing installation.

## Account AI preferences

**Settings → AI & search** has sixteen independent account controls and one Save
action. Ask Grove appears first; expand another group to adjust its controls.
Provider availability is shown beside relevant controls. Local spelling and
grammar are separate under **Settings → Writing**.
See [before-and-after settings captures](design/screenshots/ai-settings/README.md).
Ask Grove's per-conversation research/organization tools are configured separately
in the composer:

Drafts stay in memory while switching settings tabs. **Discard changes** returns
to saved preferences; failed saves retain edits, and a completed save keeps any
newer changes you made. Provider configuration uses the same Save/Discard feedback.

| Category         | Controls                                                                 | Required provider                                                            |
| ---------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Organization     | Titles and tags; note classification; suggested filing                   | Generation for titles/tags and filing; decision for classification           |
| Connections      | Linked notes; connected notebooks; guided cleanup                        | Generation; embeddings improve candidate discovery                           |
| Summaries        | Notebook summaries; personal summary; progress summaries; change digests | Generation                                                                   |
| Ask Grove        | Answers and writing; action lists                                        | Generation                                                                   |
| Connected agents | Automatic recall; automatic capture                                      | Existing agent integration; keyword recall works without AI providers        |
| Speech           | Recording transcription; read aloud                                      | Separately configured OpenAI speech, original/temporary storage respectively |

Classification changes a note's type only when its `autoKind` is enabled. Explicit
types and handoffs remain explicit. Disabling classification does not revert a type
already applied. Connection controls preserve saved reviews, hiding their derived
results while disabled. Summary controls distinguish notebook scope, personal scope
and task handoffs, including summaries supplied to connected agents.

Disabling a feature cancels its queued work and fences its in-flight output.
Re-enabling background text features schedules those features for active notes without resetting unrelated
jobs. Ask Grove can be disabled independently of summaries; existing conversations
remain readable, keyword search remains usable, and Undo remains available for
already-applied edits. Automatic agent controls keep explicit saves and reads usable
within the connection's approved scope.
Speech always requires a separate user action; enabling it never starts transcription
or read aloud. Accepted transcripts and original recording playback remain usable.

Feature availability is separate from the saved preference. The UI marks unavailable
features while retaining the user's choices; it does not show backend vendor names
to ordinary users. Editable operator configuration keeps its technical labels.
Availability describes configuration, not a successful provider health check or
remaining quota. See [product-copy guidance](development/product-copy.md).

`GET /v1/me` includes all sixteen booleans, `aiAvailability` and separate
`speechAvailable`. Session-only
`PATCH /v1/account/settings` accepts a non-empty partial update; omitted fields keep
their values. The website submits only changed fields. The keys are
`titlesTagsEnabled`, `classificationEnabled`, `noteConnectionsEnabled`,
`notebookConnectionsEnabled`, `notebookSummariesEnabled`, `personalSummaryEnabled`,
`progressSummariesEnabled`, `askEnabled`, `recallEnabled`, `captureEnabled`,
`filingEnabled`, `actionListsEnabled`, `digestsEnabled`, `cleanupEnabled`,
`transcriptionEnabled`, and `readAloudEnabled`.
The four assistance controls are on-demand and documented in
[notebook assistance](notebook-assistance.md). For new accounts, transcription defaults
off and Read aloud defaults on; existing saved choices are preserved.
Their separate provider, privacy, request and cache contracts are in [speech](speech.md).

For older clients, `organizeEnabled` updates the four organization/connection
controls and `summariesEnabled` updates all three summary controls plus Ask Grove.
Explicit independent fields take precedence in the same request. Legacy reads are
true when any member of the corresponding group is enabled. Migration 013 copies
each account's legacy choices into its new controls; agent choices are preserved.
Reindex and restore reconciliation honor these independent preferences.

## Organization, summaries and recall

The indexing worker splits notes into passages of at most 2,000 UTF-16 units. It
groups short paragraphs, keeps paragraph boundaries where possible and splits long
paragraphs at whitespace before falling back to a Unicode-safe cut. Each embedding
request contains one passage. On edits or retries, the worker reuses vectors for
identical passage text under the same embedding profile and chunking rules. An edit
that changes a boundary can also change a neighboring passage.

Hybrid recall ranks a note by its closest passage and can return that excerpt with
`contentRange` (start, exclusive end and total length). Read the full note before
editing. Relationship processing still uses one representative vector per note.
Existing indexes remain searchable until a note is edited or reindexed. Migrations
049 and 050 must run before deploying the updated workers and API; applying them
does not submit existing notes to an embedding provider.

- `remember` accepts `autoKind: true`. Explicit kinds are kept by default. Handoff
  kind and stable task ID remain explicit. `retentionDays` is independent of kind;
  handoffs default to 30 days, other notes to permanent, with a 60-day restore window.
- Enrichment exposes a generated title, topic tags, suggested kind, salience, and up
  to 30 current symmetric duplicate/complementary/conflicting relationships, with
  evidence-backed reasons. [Note and notebook connections](relationships.md) describes
  grounded assessment, coverage, review, limits and migration. Classification
  never merges, deletes, or moves a memory. Salience provides a small ranking boost
  only after lexical/semantic relevance has selected candidates.
- Library search combines text/vector candidates with scope/status/kind/tag filters.
  `searchMode` reports hybrid or lexical degradation. Queried library searches
  default to title-first `relevance`; explicit date sorts stay global. Query-free
  unsorted listing uses stable ID order. Cursors preserve timestamp microseconds and
  query/version fences; [search](search.md) owns matching/pagination details. Agent
  recall uses reciprocal-rank fusion, bounded by 6,000 characters.
- **Settings → Account → About you** and **Notebook options → Summarize notebook**
  show cited summaries. **Progress notes** opens handoffs by title. Each statement links to exact source
  IDs/revisions. Check status or regenerate on demand.
- **Ask Grove** normally retrieves at most 12 current authorized notes within the same 6,000
  character budget. Generation validates every citation and rechecks account,
  grant, source revisions/expiry, settings, and provider profile before returning.
  Search mode performs no generation; questions never implicitly save notes.
  Conversation generation uses bounded `proposals` and `target` arrays so providers
  can express absence without nullable-object ambiguity. Validated results become
  the public note proposal (or `null`) contract. Notebook organization uses a separate
  bounded batch proposal and up to 50 note excerpts (300 characters each), with
  explicit coverage. Exa/Tavily research supplies separately validated web citations;
  conversation tools and shared cost allowances are described in [Ask tools](ask-tools.md).
  Incomplete actions remain errors; Grove supplies preview-status wording and changes
  notes/notebooks only after explicit Apply. Organization Undo remains available when
  generation or organization is disabled.
- Workers use at most 80 recent sources / 24,000 source characters; `truncated`
  signals partial coverage. Model/prompt profiles and source revisions are retained.
  Corrections, moves, archive, deletion and expiry hide stale output immediately.
  Delayed completions recheck current sources, account content version and lease.
  Background changes are coalesced with a five-second delay.
- No-query recall can include cached, validated briefs within 60% of its character
  budget, leaving room for source memories. Hooks format these as generated reference
  data. Generation never runs synchronously on recall. Interactive query embedding
  has a 2500ms provider deadline, bounded further by caller cancellation/deadlines;
  worker deadlines are unchanged. Automatic hooks retain their 1.5-second overall
  budget and ordinary query-free recall path. Query-provider degradation is
  [reported separately from configuration](search.md).
- **Retry processing** and brief regeneration respect the relevant preference and
  are version/scope checked. Failed jobs stop after five
  attempts; exhausted daily budgets defer until the next database day (UTC in the
  supplied deployment). Token counts are provider-reported, not billing estimates.

## Profile changes, reset and rollout

The database stores unconstrained pgvector vectors with checked dimensions and a
profile foreign key. Queries filter by account/project/current revision and the exact
profile. The 4,096-dimensional path uses **exact search**: pgvector HNSW limits are
2,000 float32 or 4,000 half-precision dimensions, below the selected full profile.
Evaluate larger-account latency before adding approximate search or compression.

Profiles include model, endpoint, dimensions, normalization and formatting (or prompt
version for decisions/generation). Rotating credentials does not change profile identity.
Saving a changed profile queues active content for reprocessing. Old vectors are never
used by a different profile. Lower-dimensional Qwen profiles require re-embedding in
this implementation; no automatic truncation/backfill is performed.

Pause API/worker processes while applying `20261019_005_model_providers` after #11's
`004` migration, then deploy both updated processes: the job schema changes together
with its consumers. For environment-only
model changes, or recovery, use a checkout with dependencies installed and the same
runtime configuration plus `MIGRATION_DATABASE_URL` for the operator connection:

```sh
# Load the private environment into the shell first.
pnpm models status
pnpm models reindex
```

For the authorized unused-service reset, stop API/worker ingress, then:

```sh
pnpm models reset
pnpm models status
```

`reset` reports before/after counts, tombstones/hides memories and retained revisions,
clears derived vectors, enrichments, briefs, jobs and replay results, and increments
account content versions and the global processing epoch. DELETE triggers preserve authored rows/history;
this is not physical erasure. Accounts, projects, connections, model settings and usage totals remain.
`reindex` preserves memories and replaces derived queues/briefs. Apply identical model
configuration, restart API/worker, save a disposable memory, inspect all three processing
roles, verify a 4,096-dimensional vector, then test paraphrase recall and source invalidation.
Restore reconciliation discards derived work; reindex before reopening a recovered service.

## Verification evidence

The feature suite uses local HTTP provider fixtures and disposable real pgvector with
non-owner API/worker roles. It covers full dimensions, profile separation, structured
outputs, quotas, invalid citations, stale jobs, source invalidation, scoped access,
encrypted/masked configuration and reset counts. Browser fixtures exercise model settings,
cloud read-only controls, cited context and accessibility. See [testing](development/testing.md).

Historical provider/rollout results are in the [archive](archive/README.md), not
current health or model-quality guarantees. Requalify exact providers/profiles,
dimensions, citations and source invalidation after an approved deployment.

Preferences require `20261022_013_ai_preferences` after 012. Follow
[schema upgrades](operations/schema.md), drain older grouped-preference writers,
then deploy matching API/worker before website. Existing choices/notes remain;
keep the additive schema and preference-aware binaries on rollback. Restore needs
matching authority/target migrations and clears stale generated work. Test mixed
preferences and disable/re-enable during inference with `preferences-migration.test.ts`
and `models.test.ts`; provider settings/availability never establish successful paid
dispatch on their own.

Provider references: [DeepInfra embeddings](https://docs.deepinfra.com/api-reference/embeddings/openai-embeddings.md),
[System One](https://docs.deepinfra.com/api-reference/decisions/systemone.md),
[MiniMax Chat Completions](https://platform.minimax.io/docs/api-reference/text-chat-openai.md),
[pgvector limits](https://github.com/pgvector/pgvector/tree/v0.8.0).
