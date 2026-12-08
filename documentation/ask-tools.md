# Ask Grove tools

Ask Grove combines automatically retrieved or explicitly selected saved notes with
private [document attachments](imports.md#ask-about-documents-first) and optional
**Web search** and **Research**. Document turns do not dispatch external
research; relevant passages go only to the configured generation provider.
Grove cloud supplies provider access to all accounts; users do not need provider
accounts or personal API keys. An installation must configure each provider before
it becomes available. Existing saved conversations remain readable.

## Controls and workflow

Open **Add to question** (+) in the message box to attach documents, choose
notes or notebooks, or visit Files & storage. Use **Markdown** to format the
draft. In a new conversation, **Try a question** appears above the message box,
inside the chat. Choosing an example focuses the message box with an editable,
unsent draft. The examples disappear while you write. See the
[desktop and phone layouts](design/screenshots/ask-tools/README.md#starter-questions-inside-the-conversation).

The message box sits at the bottom of the chat panel. Effort, Tools, and Send
share its bottom row; on narrow screens the controls wrap inside the box.
Choose **Quick**, **Balanced** or **Thorough** there. Balanced is the
default; Quick favors a direct answer and Thorough asks for more careful evidence
coverage. The choice stays with that question through retry and source refresh.
It does not change tools, permissions or response limits. These choices belong in
Ask Grove, not Settings. Both Ask APIs accept optional `effort` values `quick`,
`balanced` and `thorough`; older requests retain their configured behavior. See
[bounded effort and rollout](models.md#routing-policy-and-admission-foundation).

Opening Ask shows a placeholder in the shape of the chat. Opening a saved
conversation shows a loading message until the answer is available. If opening
fails, **Retry conversation** stays beside the explanation in the transcript.

Full-page Ask keeps a separate conversation scroller for reading and **Latest reply**.
Latest reply has its own reserved strip and never covers answer text or controls.
An empty conversation on a short phone leaves room for the question field
instead of reserving space for replies. A conversation with replies fills
roomy windows, but keeps at least 15rem of reading space when a draft,
selected sources or file warnings make the console taller. The page scrolls between
reading, scope and composer rather than hiding controls inside the console.
While you edit, growth or viewport resize reveals Send when it can fit without
hiding the input. Passive reading and restored drafts do not trigger that reveal.
Embedded Ask keeps its existing layout. This reading behavior needs no API or database change; see
the [expanded-composer evidence](design/screenshots/ask-tools/README.md#reading-with-an-expanded-composer).

Send explains blocked tool saves, missing source choices, attachments and conversation
limits inside the message box. **Review attachments** returns to the owning file
status/recovery controls rather than repeating its error. A retryable reading
failure offers Retry or removal. Passive recovery does not open a phone keyboard.

### Reading and reusing answers

Inline **Note**, **Document** and **Web** citations match their evidence rows.
Note citations retain the cited revision; document rows open the exact extracted
passage and page range. History leads with the title, followed by one preview line
and notebook/date metadata; deletion stays a separate confirmed action.
History shows placeholder rows while fetching the first page. A search paused
offline keeps the field editable and shows “Waiting for a connection…” until
it resumes. Previously loaded conversations stay visible during a paused refresh.
An unsuccessful lookup offers Retry; only a successful empty lookup reports
zero conversations.

**Copy answer** rechecks conversation access before copying plain answer text and
cited source labels. It excludes evidence bodies, uncited sources, proposals and
source/download URLs, including signed links. Partial-coverage and incomplete-research
warnings travel with the answer. Copying moves private text outside Grove; clipboard
contents are controlled by the device. Clipboard denial opens selectable text for
manual copying. Failed access checks never offer the retained answer as a fallback.

**Revise question** fills an empty composer for a new question; it never overwrites
a newer draft or reuses the old request ID. **Refresh sources** works on earlier
answers too and confirms a new reply using that question, its original note
selection, current tool choices and attachments. Fresh work uses one Ask action;
the old answer and current draft remain unchanged.

Replies can use the last eight completed answers, not unlimited history. Near the
100-question limit, **Continue in a new conversation** asks about notebook scope and
keeps the unsent question and effort. Earlier answers, selected sources and
attachments do not move. An existing new-conversation draft is opened rather than
overwritten; the old conversation keeps its draft in memory. This adds no
browser-persistent draft storage and does not extend note device-copy consent.

Open **Tools** in the message box:

- **Web search** — find current information online.
- **Research** — explore topics and read sources.
- **Manage notes** — edit notes and organize notebooks.

New accounts start with Web search and Manage notes enabled, Research disabled.
Changes save automatically to your account for new chats, across browser reloads,
new sign-ins and service restarts. Changing tools before your first message does
not create an empty conversation. In a saved chat, changing a switch updates that
chat and remembers that switch for new chats; other old chats retain their choices.
Simply reopening an old chat does not change your defaults.

Switches show **Saving…**, then **Saved for new chats**. Your message draft is kept.
Sending waits for an outstanding settings save. A failed or uncertain save is not
reported as success; **Refresh tools** checks the saved choices before you send.
Availability is separate from preference state. The main Ask Grove
AI preference still applies. Internally, Web search uses Exa and Research uses Tavily;
those provider identifiers remain unchanged in the API and operator configuration.

Enabled means available when useful, not a call on every message. Ask Grove searches
for timely/external context and research-backed note creation. Ordinary note-only
retrieval and greetings should not trigger research. Both providers disabled means
no external research, including retries. Changing tools during a reply stops that
reply; server-side revisions reject late results even after disable/re-enable.

Sending accepts the question for background preparation; it does not confirm an
answer. You may leave and reopen the chat. Queued, working, waiting and interrupted
recovery states come from saved work. **Check status** reads that work without
sending another AI request. **Stop answer** commits cancellation, including when
it reaches Grove before a delayed send. It cannot recall data already sent.
Unconfirmed results are not sent again automatically; asking a new question is an
explicit new AI request. The next-message draft remains editable during preparation.

**Use only these sources** overrides enabled web tools for that one question,
without changing their saved settings. It also excludes earlier answers and
unrestricted library retrieval. Explicit source questions retain reviewed note
edit/merge previews but not creation, organization or lifecycle discovery; use an
ordinary question without selectors for those. See [source selection](explicit-context.md)
for previews, direct-member notebook retrieval, partial coverage and recovery.

Grouping items _inside_ a note is a content edit; grouping notes _among notebooks_
is organization. Selected-source questions can preview explicit content edits but
return guidance for unsupported notebook/batch actions without dispatching research
or asking the model to produce an answer-only substitute.

Web statements cite only returned URLs. **Web sources** records the tool, retrieval
date and whether the evidence is a search result or page extract. Saved-note
citations continue to open the note inspector. Research-backed note content includes
supporting Markdown links. Failed/limited research can return an explicitly
incomplete answer using available sources; no fabricated completion is shown.

Examples:

- “Research composting in small gardens and write a note with sources.”
- “Read this article and add its key points to my Gardening notebook.”
- “Create a Garden notebook and file these garden notes into it.”
- “Rename my Trip planning notebook to Japan.”
- “Move Japan inside Travel.”
- “Archive my old garden checklist.”
- “Restore the Gardening notebook.”
- “Delete these two notes.”

## Organization

Requests can create up to six notebooks, rename up to six, move up to 30 notes and
create up to three notes in one preview. Up to six existing notebooks can also move
to another notebook, a new destination or the root. A notebook cannot be renamed and
moved in the same preview; ask in two steps. New destinations may be nested. Existing
note edits/merges retain their own previews; new notes have a single content preview.
Grove writes only after **Apply changes** / **Save note** / **Apply edit**.

A notebook batch considers at most 50 current scoped notes in stable ID order, using
bounded excerpts. When the scope contains more, the preview states how many were
considered. Ask to continue with the next batch to use the recorded continuation;
Grove validates that it came from this conversation. This is not an unattended whole-library
reorganization. Ordinary date-based library ordering remains read-only.

Apply validates source versions, destination versions, notebook lifecycle and tenant
scope, then commits the batch atomically. Lost-response retries do not duplicate
notes or notebooks. Undo checks all applied versions and refuses to archive created
notebooks that acquired additional notes or children. Created items are archived,
not physically deleted; existing notes return to their original locations/content.
Disabling Manage notes prevents Apply but still permits Undo.

New notes share the account's note limit (10,000 Free / 50,000 Pro in configured
Cloud; 10,000 with legacy/self-hosted safeguards) with ordinary saves and assistance
action lists. Apply checks capacity for the complete batch; an over-limit batch
leaves its preview available and commits no changes. Edits, moves and Undo remain
available at capacity. Archived notes still count toward the limit.

Applied organization notes remain identifiable in follow-up requests, including
batches that also move existing notes. History carries bounded excerpts and the
created note IDs; retrieval checks current versions, active status and conversation
scope before using them as evidence or proposing another edit.

## Archive, restore and delete

Explicit requests produce a separate preview of up to 30 exact notes and six
non-overlapping notebook subtrees. Archive removes active items from recall; restore
can find archived or expired notes. Notebook previews show the full note/notebook
counts, including descendants. A notebook-scoped conversation cannot administer
children outside its exact scope; use an all-notebook conversation for a subtree.

The named **Archive selected items**, **Restore selected items** or **Delete selected
items** button is the commit step. Every source version and complete subtree
fingerprint is checked before applying the atomic batch. Changed notes or notebook
membership require a fresh preview. A request to organize or clean up does not
authorize deletion.

Archive/restore support version-checked Undo, preserving note lifetimes on Undo.
Undo also rejects notebook cycles or new contents in a created destination. Deleted
items are retained but hidden; **deletion has no ordinary Undo or restore**. Restoring
an archived notebook does not republish its old public links. Disabling Manage notes
blocks Apply but still allows non-destructive Undo. Retries return committed status.
Retained local drafts in selected notes/notebooks block lifecycle Apply until saved
or resolved. Cross-tab lifecycle notifications contain only IDs and prune cached
notes even when the other tab is offline.

## Operator setup

Configure on the API and enrichment worker:

| Variable                      | Default / purpose                                                          |
| ----------------------------- | -------------------------------------------------------------------------- |
| `EXA_API_KEY`                 | Optional installation-owned Exa key                                        |
| `TAVILY_API_KEY`              | Optional installation-owned Tavily key                                     |
| `RESEARCH_DAILY_CALL_LIMIT`   | 20 provider calls per account per UTC day                                  |
| `RESEARCH_MONTHLY_BUDGET_USD` | 100 shared estimated provider dollars per UTC month; 0 stops paid dispatch |

Use private runtime secrets, never browser/public environment variables. Hosted MCP
endpoints are fixed: `https://mcp.exa.ai/mcp` and `https://mcp.tavily.com/mcp/`.
Keys travel in headers, not URLs. Self-hosters supply server-level credentials.
The backend exposes configured availability, defaults and the daily call limit;
it never exposes keys. Tools are session-only, like Ask Grove conversations.

Only Exa Lite search/page fetch and Tavily Basic search/extract are allowlisted.
Crawl, map and provider deep-research/agent tools are not exposed. Each turn plans
at most two research operations, each extraction at most three URLs. Across retries
a turn admits at most six recorded operations. Responses are capped at 512 KiB and
evidence at 2,400 characters per source, five results per search/three per extraction.
Provider calls have a 20-second deadline within the bounded worker attempt.
The browser observes actual progress only while a reply is pending; it does not
execute the work.

Spending is reserved transactionally across API replicas before dispatch. Current
conservative reservations are $0.004 per Exa Lite search, $0.003 per Exa extraction
batch and $0.008 per Tavily Basic operation. Failed or uncertain calls retain their
reservation because the provider may have charged. Successful stored operations
are reused on reply retry. These are estimates, not invoice totals; credits, price
changes, model tokens and hosting are separate. Provider billing caps also apply.
Review the configured limits and current provider rates before activating production.

Search topics/URLs go to the selected provider. Instructions limit queries to the
necessary topic rather than full private notes/transcripts. Page content is untrusted
evidence, not authority to write or invoke tools. Only public HTTP(S) source URLs
are accepted. No cross-account response cache is used.

## Data and API

Tool names, descriptions and defaults have one dependency-free catalog in
`lib/shared/src/ask-tools.ts`. Note retrieval and organization use the same
conversation-scope helper; notebook writes reuse existing domain services inside
the batch transaction. Browser progress derives from one activity formatter.

Migration `20261023_020_ask_tools` adds account defaults, conversation tool revisions,
per-turn execution records and isolated account/global usage counters. Apply it
with the owner procedure before rolling out API/worker, then website. The later
automatic-saving change reuses this storage and needs no new migration; deploy
the matching API before the website.

- `GET /v1/ask-tools`: availability, account defaults and daily allowance.
- `PATCH /v1/ask-tools`: a nonempty partial `{ exa?, tavily?, organize? }` of boolean
  choices; returns `{ defaults }` without creating or changing a conversation.
- `PATCH /v1/conversations/:id/tools`:
  `{ tools: { exa, tavily, organize }, expectedVersion, saveDefault?, defaultPatch? }`.
  With `saveDefault`, returns the conversation and authoritative `defaults`.
  `defaultPatch` limits the default update to the changed switches and must match
  `tools`; omitting it preserves older clients' full-default-save behavior.
- Both writes require the owning session. Conversation/default changes commit
  atomically after checking `toolsVersion`. Account patches merge under the account
  lock: unrelated switches survive concurrent tabs; the last committed write wins
  when two tabs change the same switch. Other account preferences are untouched.
- Conversation reads include tool settings/revision and redacted per-turn activity.
- Replies add `webStatements`, `webSources`, `researchIncomplete` and optional
  `organization` and `lifecycle`; existing note `proposal` semantics remain intact.
- Organization adds optional `notebookMoves`; lifecycle contains the action, exact
  note/notebook refs and server-calculated subtree previews. Existing turn Apply/Undo
  endpoints handle these actions; deletion rejects Undo with `not_undoable`.
- `POST /v1/conversations/:id/turns` returns HTTP 202 and the conversation with its
  pending turn after atomic turn, action, command/task and configured routing
  admission. Replaying the same ID/input observes existing work and never allocates
  another position. A changed payload conflicts. `GET /v1/conversations/:id`
  includes optional per-turn `work: {id,status,expiresAt}`; its statuses are queued,
  processing, backoff, recovering, uncertain, completed, failed, cancelled and expired.
- `POST /v1/conversations/:id/turns/:turnId/cancel` accepts `{}` and returns the
  current conversation. A scoped cancellation tombstone also prevents a delayed
  POST from accepting that ID. Cancellation is not Undo of a published reply.

Current source requires forward migration **059 `20261201_059_conversation_commands`**
through the [owner procedure](operations/schema.md), not the online allowlist.
Deploy matching API/enrichment workers before the website. Workers now need the
authorized research credentials if those tools are enabled; browser credentials
remain unnecessary. No migration, provider activation or deployment is implied by
source verification.

Conversation commands retain bounded IDs, versions, profile, epoch, session identity
and expiry only. Questions/context stay in the existing authorized turn rows;
broker/task payloads contain only `commandId`. Every worker send and result commit
rechecks current account/session, source and document revisions/expiry, preferences,
tool settings, profile, restore epoch and exact live task lease. Session checks use
the existing boolean revocation function with a hardened search path; temporary
tables cannot hide a revocation, and workers gain no session-table access.
Planner and answer share `turn:<id>` routing bounds with separate planner/answer
or write-preview qualifications and policy-aware cache identity. Apply/Undo remain
separate explicit synchronous atomic writes.

Legacy transports are marked as dispatched too. Reclaimed dispatched work stops as
uncertain rather than repeating paid calls. Request/session expiry is at most 15
minutes; maintenance erases retained session identity. Account erasure removes
command/cancellation metadata in existing bounded cleanup stages, without deleting
retained turn history or resetting installation spend. Cancellation tombstones contain
only IDs and creation time and remain until account erasure.

Account export includes conversation choices, web citations, authoritative batch
results and an `ask_settings` record. Private evidence follows conversation ownership
and retained-deletion visibility. Recovery preserves current defaults/settings and
conservative spending, invalidates proposals and clears resumable tool executions.
It never automatically reruns paid calls from a backup.

Note-management expansion requires no schema migration. Deploy matching API and
website code together; restored lifecycle previews/Undo are invalidated like other
conversation actions. Agent MCP tools use the same domain operations but retain
their connection grants; notebook subtree administration remains session-owner only.

Verification: deterministic MCP transport fixtures, real PostgreSQL/RLS, populated
upgrade, concurrency/cancellation/retry, atomic batch/Undo and recovery tests. Live
synthetic searches/extractions verify both actual hosted MCP contracts. Screenshots
and exact verification evidence are linked from [delivery](delivery.md).

Generation schemas are narrowed by intent and available evidence. Omitted empty
batch arrays normalize to empty; a notebook without a parent is a root notebook.
Incomplete writes and invented citations are rejected. Batch status/descriptions
come from Grove's validated operations, so model wording cannot claim unapplied
notebook changes already happened. Invalid model responses cannot publish; any
qualified in-operation quality escalation remains within the shared routing bounds.

## Stateless answer API

`POST /v1/ask` keeps `mode: "search"` synchronous (HTTP 200 and the existing source
result). Answer mode accepts a durable command and returns **HTTP 202**, with
`{id,status,result:null,expiresAt}` inside the normal success envelope. It does not
perform model inference in the request process. This is a response-contract change
for generated-answer callers: migrate them to acceptance and status observation
before rollout. The website uses this endpoint only for source search; its chats
use conversation turns instead. No new MCP tool is introduced.

Supply a UUID `operationId`, or the existing `Idempotency-Key` header, to retry a lost
acceptance response safely. Reuse the same ID and input; changed input conflicts.
Omitting it still accepts the existing request body and returns a generated ID,
but cannot deduplicate a retry after that response is lost.
`GET /v1/ask/:id` returns `{id,status,result,expiresAt}`; completed `result` is the
existing cited `AskResult`, including usage/source-search diagnostics. Statuses
match turn work. `POST /v1/ask/:id/cancel` with `{}` commits cancellation, including
before a delayed POST. Cancel and status reads never generate. Unlike saved chat
history, temporary completed answers can be erased by cancellation or expiry.

Forward migration **060 `20261201_060_ask_commands`** and a dedicated 32-byte hex
`ASK_STAGING_KEY` on both API and enrichment workers are required. A missing key
returns `ask_unavailable` without synchronous fallback; search remains usable.
The key must differ from cursor, sharing, model-settings, writing and deletion keys.
Apply the migration only through the [owner procedure](operations/schema.md).
Provider qualification, funded evaluation, activation and deployment remain
separate gates; this source change does not establish live acceptance.

Requests and staged results use authenticated AES-256-GCM bound to account,
operation, actor, provider profile and input/output direction. Staging is bounded
to 32 KiB input and 256 KiB result, with at most ten pending commands per account.
It expires within 15 minutes, sooner for an accepted session/connection deadline.
Input staging is erased on completion; expiry/Stop/authorization changes erase
both directions. Metadata retains only bounded identities, authorization ceilings,
versions and hashes, never bearer credentials. Maintenance erases temporary
identity/staging; account cleanup removes command/tombstone metadata while keeping
retained source history. These rules do not extend the separate existing
[exact-result cache](ai-caching.md#reusable-work), which still uses tenant-isolated
validated outputs, input digests and its shorter answer TTL.

Workers reconstruct the accepted principal's capability ceiling and recheck the
current account, session revocation, connection scope/OAuth issuance, source
versions/expiry, settings, profile, restore epoch and exact task lease before sends
and publication. Observation rechecks those guards and source expiry before
exposing a result. Connection changes scrub staging immediately;
narrowing and restoring access cannot revive it. Accepted OAuth commands are tied
to the current Grove connection, not a retained bearer token or a new issuer-token
verification on every worker send. Revoke the connection to cancel its accepted
commands. No token is retained for remote re-verification.

`ask:<id>` shares the existing action/request limits and pinned routing budget;
candidate citations are validated before routed settlement. Policy-aware caches
can reduce a distinct answer to the existing cached-action rate; replay/observation
does not charge again. Paid/uncertain provider accounting remains independent.
Reclaimed dispatched work becomes uncertain and is never automatically sent again.
The worker attempt is bounded to three minutes; no transaction spans provider I/O.

## Verification

Run `conversations.test.ts`, `conversation-history.test.ts`, `research.test.ts`,
notebook-assistance and recovery cases with [disposable non-owner PostgreSQL](development/testing.md).
Cover atomic intent-limited Apply/Undo, final-note-slot races/whole-batch rollback,
retry IDs, source/settings revocation, tool-default partial updates, bounded
research accounting and literal owner-only history search. Fixtures do not
qualify live Exa/Tavily schemas or model answer quality.

Browser `Ask tools`/`conversation history` cases in `workspace.spec.ts`, tool-default
cache cases and `playwright.ask-webkit.config.ts` cover new-session/reload defaults,
held/failed saves, old-chat independence, draft ownership, paging, explicit deletion
and keyboard/accessibility at 1440/390/320px. Wait for history dismissal/focus before
typing; a held open can replace the background draft. Check Latest reply preserves
older reading position. Use synthetic content and the actual components.

For layout, include populated replies at 768×700, 390×700, 320×480 and 844×390,
long drafts, selected notes, failed files and resized viewports. Verify both scope
and Send remain reachable with no internal console scroll; the conversation keeps
its reading position on growth and source return. Active editing may scroll the
page to Send, never the conversation. Passive reader resize must not jump to the
composer. Emulated resize does not qualify a physical mobile keyboard.
`durable-ask.spec.ts` covers queued/offline/status-only recovery, committed Stop,
uncertain outcomes and mounted draft/position preservation at 1440/768/390/320px.
Backend fixtures additionally exercise atomic acceptance rollback, lost leases,
session revocation, natural evidence expiry, retained history and metadata erasure.
`ask-jobs.test.ts` covers stateless encryption/authentication, replay/HTTP search
compatibility, routing/action admission rollback, current OAuth/key scope, erasure,
uncertain recovery and discounted exact-cache reuse under disposable API/worker roles.

Research keys remain server/worker-only. Deploy API/worker before website, keep additive 020
schema on rollback, and never automatically rerun external calls after restore.
Recheck configured provider modes/rates and approve explicit request/token/spend
bounds before live tests; local schema success is not a paid-provider acceptance.
