# Note and notebook connections

Open **Linked notes** in a saved note’s toolbar and select a connection. Use
**Back to linked notes** to return to the list, or close the panel to resume
reading or editing. You can also use **List / Graph** in Notes or an open
notebook and select an edge. Compact rows show the other note,
category and a short reason; notebook lists use the same layout. Endpoint lists
start with five results and offer **More connections**. See the
[view switch previews](design/screenshots/note-relationships/README.md#list--graph-switch).

If the graph can’t load connections, your notes stay available. Select **Try
again** above the canvas to retry without clearing the current view.

The compact **Connection** inspector shows the reason and links to both endpoints.
Expand **Supporting notes** for current excerpts and notebook coverage. Source
revision numbers are checked internally. Graph guides and the keyboard-accessible
**Connection list** are collapsed until opened.

- **Related** requires a concrete, useful link: for example the same recorded
  director/studio, base spirit, perfume brand/base notes, vacation destination,
  specific event or mechanism. One strong supported link is sufficient.
- **May conflict** identifies incompatible asserted claims about the same subject
  and property under overlapping conditions and time. Different films, recipes,
  products, trips, tastes or environments are not automatically conflicts.
  An edit timestamp alone does not establish which claim is correct.
- **Possible duplicate** identifies substantially equivalent information and
  explains differences. A single repeated sentence is insufficient.

Shared filing, note type, review format, ratings, “Rewatch”, generic praise or broad
topics are not enough, even together. Grove abstains when a specific link is not
supported; Related is not a fallback for pairs that are neither duplicate nor
conflicting. Attributes must be recorded in the original notes: Grove does not
look up missing directors, brands or ingredients or fill them from model knowledge.
Ingredient roles, negation, uncertainty and explicit supersession matter.

On phones, **Linked notes** opens a bottom panel. **Compare notes** expands
the two read-only notes below the review actions on narrow screens.
**Hide comparison** returns to the connection, and **Back to linked notes**
returns to the list. On wide screens, comparison opens in its own panel over
the retained editor.
**Dismiss suggestion** removes the connection from both views. **Undo dismissal**
checks the assessment revision and review version; it cannot overwrite a newer
review or changed sources. Ask Grove's explicit preview/apply/undo flow remains
available for requested merges.

Automatic note comparisons stay within a notebook, or within Unfiled.
**Notebook options → Connected notebooks** and **Graph → Notebooks** explain
connections between collections. Only directly filed active, unexpired notes
participate; sub-notebooks are independent. Both notebook endpoints and every
cited note must be accessible. Parent grants do not include children.

When the notebook directory refreshes, the selected notebook’s panel shows its
current name. If it leaves the graph, its panel and **Open notebook** link close.

Notebook explanations show **Shared thread** or **Shared context**, with a visible
**Partial coverage** qualifier when only some eligible notes were examined. The
expanded supporting notes show the number examined out of each notebook's total.
Broad context requires examining every eligible note, with at least two distinct
supporting contents covering half of each collection. Sampling a large notebook
therefore produces a qualified thread, even when discovery processed every note.
Duplicate text never inflates supporting-note counts. Dependencies are directional
only when explicitly evidenced; these are not whole-notebook conflict/duplicate badges.

## Processing and limits

[Automatic routing](models.md#routing-policy-and-admission-foundation) qualifies relationship
judgments separately from summaries. Each send checks the exact current pair,
source revisions, profile and worker lease. Unsupported evidence stays a terminal
routed validation failure, not permission to send the pair through every model.

Generation is asynchronous and respects independent note/notebook connection preferences and the shared daily
inference budget. Turning summaries off does not disable relationships or enqueue
replacement briefs. Generation-disabled installations expose a disabled state,
without inventing explanations for legacy enum-only labels.

- Note discovery combines exact matches, lexical matches and current same-scope
  vectors: at most eight new candidates, plus twenty existing pairs per scan.
  Lexical hints sample the whole note, retain short terms such as gin/rum and
  rerank at most 32 lexical results by distinguishing overlap rather than repeated
  template words. A broad sixteen-result query is supplemented by at most sixteen
  matches for hints least represented in that shortlist, so frequent templates
  cannot always crowd out distinguishing facts before reranking. This uses at most
  two lexical queries, not one per term. Lexical/vector rankings are interleaved
  within the same cap.
- Canonical ordered pairs coalesce reverse-direction jobs. Current unrelated
  results are cached too. Unchanged-source retries preserve dismissals.
- Notebook profiles scan 64 notes per job, persisting progress, a centroid, bounded
  lexical terms and twelve diverse representatives. Up to 128 terms reserve half
  the vocabulary for minority hints rather than only frequent template words.
  All eligible notes participate in discovery; bounded sampling cannot preserve
  every subject. Old/new notes also supplement assessment selection.
- Discovery walks other current notebook profiles in resumable batches of twenty,
  retaining at most five lexical and five vector hints across batches. Lexical
  overlap is weighted by within-notebook document frequency; a single shared term
  can nominate assessment, never establish a link. Interleaved rankings propose
  at most five candidate notebooks. Re-enabling connections resumes an interrupted
  discovery pass. Two highest-weight shared terms nominate original source notes,
  alongside diverse/vector representatives and oldest/newest supplements.
  Generation sees at most eight original notes / 12,000 characters per side.
- Grounding requires verbatim excerpts, exact versions and evidence from both
  endpoints. Generation must also identify one specific bridge, its endpoint
  facts/conditions and which excerpts support each side. Template/organizational/
  generic-topic bridges abstain. Malformed or unsupported citations remain errors.
  Internal support fields do not change the public connection contract or add a
  second model call. Deterministic validation establishes provenance and structure,
  not semantic truth: model judgments still need labelled quality evaluation.
- Reconciliation resumes at most 100 note scans and 20 notebook profiles per pass.
  It also schedules at most twenty old-policy pairs per level, skipping already
  queued/exhausted jobs for the same source snapshot so later pairs are not stranded
  behind the scan window. A changed version or expiry can replace that failed job.
  Failed jobs remain exhausted until explicit retry or a changed source snapshot;
  budgets defer until the next
  database day. Pair records are checked before spending another generation request.

Edits, moves, archive/restore and deletion change source identities. Notebook
content counters invalidate a claim even when an uncited note changes. The earliest
eligible expiry invalidates the notebook snapshot without requiring a write.
Publication also rechecks the job lease, committed provider profile and settings.
Deleted source text is scrubbed from notebook assessments and profiles immediately.
Pair review metadata remains separate from worker output.

## HTTP contract

`POST /v1/relationships/search` accepts:

```json
{ "level": "note", "endpointId": "NOTE_UUID", "limit": 30 }
```

Use `level: "notebook"` with a notebook ID. `connectionId` selects an inspector
record; `includeDismissed` permits reviewing/undoing a dismissed suggestion.
`endpointIds` (up to 100, including an empty array) returns only edges between
loaded endpoints. Signed cursors bind account, connection grant and filters.
Pages include `items`, `nextCursor` and `ready|pending|failed|disabled` status.
Restricted credentials receive no global processing counts or hidden endpoints.

`POST /v1/relationships/:level/:id/review` is owner-session-only:

```json
{
  "operationId": "OPERATION_UUID",
  "expectedRevision": "64_HEX_CHARACTERS",
  "expectedReviewVersion": 0,
  "dismissed": true
}
```

Undo sends `dismissed: false` with the returned review version and a new operation
ID. Replays reauthorize and validate current sources. Stale reviews return 409.
`POST /v1/relationships/:level/:endpointId/retry` retries processing for that
authorized endpoint. Retry preserves review decisions.

Legacy `enrichment.relationships` remains available (up to 30 current symmetric
links), now adding `connectionId` and `reason`. Detailed excerpts live in the
relationship read. Library/recall projections batch relationship reads rather than
fetching them per note. Graph pages show up to 100 loaded notes or notebooks and
make the selected coverage explicit. Account NDJSON export includes `type: "relationship"` records,
their level, assessments and review state.

## Migration and recovery

The original relationship tables require migration
`20261021_010_relationship_evidence`. The substantive-bridge policy adds **no new
SQL migration**. Its `relationships-v3-*` profile includes the explicit policy
version as well as provider profiles, invalidating old positives and abstentions.
Reconciliation rebuilds bounded derived assessments without rewriting notes;
graphs may temporarily show fewer connections while work respects daily budgets.

Pause/drain **all** old enrichment consumers, deploy matching API/worker code, then
resume dispatch. Do not run v2 and v3 workers together: separate claim profiles
prevent claiming each other's jobs, but an already-running old binary can still
write the canonical pair table. This is a coordinated cutover, not a database fence
against arbitrary old binaries. New readers hide old-policy results immediately
on fresh reads; already-open/offline browser snapshots retain normal refresh rules.
No bulk live backfill or production rollout is part of feature verification.

Pair IDs and unchanged-source dismissals survive reassessment. Assessment revisions
include profile identity, so an old inspector cannot review/undo a new-policy
assessment. Changed sources require fresh review. Cleanup uses the same substantive
duplicate/conflict policy and its own policy-versioned preview profile; unrelated
assistance kinds keep their cache identity. Existing reviewed Apply/Undo authority
is unchanged. Verify concrete positive links, template-only abstention, canonical
graph/list agreement and stale cleanup-preview refusal on synthetic notes before
resuming dispatch.

Model reindexing clears profiles/scan checkpoints and schedules reconciliation;
pair reviews survive. Recovery reconciliation copies current authoritative
review decisions, increments review versions, invalidates explanations and clears
old operations/jobs before rebuilding. Account deletion cascades pair/profile
records. Explicit model-data reset clears notebook artifacts with the notes.

For application rollback, pause consumers and retain the schema/review metadata.
Older binaries do not understand policy-aware dismissal carryover: prefer a
compatible forward fix or keep enrichment paused until an owner-reviewed rollback
procedure preserves review decisions. Do not resume old writers blindly. Follow
[deployment guidance](deploy.md) and the protected release process.

## Quality evaluation

`tests/fixtures/relationship-quality.ts` contains an explicitly labelled synthetic corpus:
paraphrases, partial overlap, dates, negation, changed decisions, environments,
uncertainty, prompt injection, mixed claims, notebook coverage and empty notebooks,
plus film/cocktail/perfume/journal hard positives and negatives. Development and
held-out cases are marked separately; the original cases belong to development.
Run it with a server-side generation credential:

```sh
GENERATION_API_KEY=... pnpm exec tsx scripts/testing/relationships.ts --live --output=/tmp/opencode/grove-relationship-quality.json
# Explicitly cap a repeated run, or select --split=development / --split=held-out:
GENERATION_API_KEY=... pnpm exec tsx scripts/testing/relationships.ts --live --repeat=3 --max-calls=114
```

The runner makes one request per case/repetition and refuses selections above the
explicit cap (50 default, 200 maximum; at most three repetitions). Provider/model
can be selected with `GENERATION_PROVIDER`, `GENERATION_URL`, `GENERATION_MODEL`.
It prints synthetic reasons/excerpts, per-label precision/recall, domain results,
token usage and mismatches. Transport/schema failures remain separate; repeated
runs are not independent labelled examples. Supplied-pair evaluation does not
measure retrieval recall. Database tests separately exercise bounded text-only
discovery amid distractors. Review explanation support, not only label matches.
See [quality evidence and limits](development/connection-quality-results.md).

The transport cap counts actual requests, including failures or any future adapter
retries, and a fatal provider error stops all repetitions. Disabled providers are
rejected; `openai-compatible` requires an explicit URL and model rather than
silently inheriting MiniMax defaults. Reports include provider/model/policy identity,
support bridges and completeness. `--output` atomically replaces its path only
after a complete run (including completed runs with label mismatches); interrupted
or fatal incomplete runs preserve the previous report. Avoid shell redirection over
an existing result, which truncates the file before the runner starts.

Existing split labels identify development partitions; cases inspected during
tuning are not an independent held-out evaluation, regardless of their label.
Approve provider/model and request/token/spend bounds before a paid run.

For deterministic verification, run `relationship-evidence.test.ts`,
`relationship-discovery.test.ts`, `relationship-evaluation.test.ts`,
`relationships.test.ts`, `notebook-assistance.test.ts` and recovery with the
[disposable non-owner fixtures](development/testing.md). Cover template negatives,
bounded candidate recall, minority threads, source/profile/expiry fencing, retained
Dismiss/Undo and cross-tenant denial. Browser graph/evidence/cache/cleanup cases
and `playwright.relationships-webkit.config.ts` check exact excerpts, partial
coverage, focus return and narrow layouts; native fullscreen graph is Chromium-only.
