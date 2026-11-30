# Ask Grove experience review

30 November 2026. **Research and proposals only; no application changes.**

## Recommendation

Prioritize truthful recovery and a usable reading area before adding chat features.
The largest immediate improvements are an authoritative **Reload conversation**,
resuming observation of pending replies, and a short-window layout that does not
sacrifice the answer to composer controls. Keep Grove’s defining behavior: grounded
answers, visible source scope, and reviewed—not automatic—note changes.

This review extends the existing Ask reading/evidence plan (U15/U16/U20), not a
second implementation of it. Shared controls and copy changes are independently
under review in [#386](https://github.com/miniaxolotl/grove/pull/386) and
[#389](https://github.com/miniaxolotl/grove/pull/389). Rebase the findings against
accepted predecessors before coding. Merging this report does not authorize fixes,
new provider calls, migrations or deployment.

## Evidence and limits

Baseline: [`a51c77e`](https://github.com/miniaxolotl/grove/commit/a51c77e12d560e370189acaf16b91ff4dd834b35),
product 1.11.43; production website CSS build `ywKtee3iBi8ghEXlAtNIY`. The replay uses
actual components, synthetic HTTP responses, stubbed authentication/navigation and
loopback-only traffic. Desktop 1440×900, tablet 768×700, coarse-input 390×700 and
320×480. It produced 33 captures and 23 expected-observation checks, including
reproductions of defects; these are **not 23 passing product acceptance tests**.
There were no page exceptions or blocked scenarios in the final replay.

See the [reviewed captures and measurements](../design/screenshots/ask-tools/research-20261130/README.md).
Four empty-state axe checks found no WCAG A/AA violations in `main`; this does not
qualify all states or accessibility. Existing source tests inform the regression
plan, not a claim that every backend contract was rerun during this R&D.
No real provider, customer conversation, production database, payment or file
store was used. Physical keyboards, screen readers, real browser zoom/soft keyboard,
WebKit, long-history performance and model answer quality remain unqualified here.

## What already works

- Saved conversations, literal title/question search, date grouping, paging and
  explicit conversation deletion already exist. Deleting a chat does not delete
  saved notes; retained originals have separate privacy consequences.
- Drafts and selections survive in-app conversation/navigation changes. Citation
  dismissal restored focus and preserved the draft at all four replay widths.
- Source selection uses IDs, direct notebook membership and explicit strict mode.
  Removing the last source does not silently broaden retrieval. Coverage, changed
  revisions and unavailable evidence already have contracts.
- Web search, Research and Manage notes are independent tools with account defaults,
  per-chat choices and save reconciliation. They are not three missing features.
- Note creation/edit/merge, organization and lifecycle actions already have previews,
  explicit commit controls, version checks and applicable Undo. Preserve those gates.
- Document extraction is worker-backed; private document citations and reviewed
  text import already exist. Do not replace them with automatic library saves.
- The reader already avoids forcing older reading positions to the latest answer.
  Search retains previous results while refining; do not regress these behaviors.

## Prioritized findings

Priorities reflect impact, not measured incident frequency. **Confirmed** means
source-traced and, where stated, reproduced in this fixture—not live production.

| ID  | Priority | Finding                                                             | Evidence                               | Proposed ownership              |
| --- | -------- | ------------------------------------------------------------------- | -------------------------------------- | ------------------------------- |
| A1  | P1       | Reload can reuse the snapshot it should reconcile                   | Browser + cache trace                  | Recovery                        |
| A2  | P1       | Reopened pending replies do not resume observation                  | Browser + state trace                  | Recovery                        |
| A3  | P1       | Short-window reading area collapses                                 | Measured + screenshots                 | Existing Ask UI slice           |
| A4  | P1       | Long reply/research execution remains request-bound                 | Architecture trace                     | Separately approved worker work |
| A5  | P2       | One send failure appears twice, with competing recovery             | Browser + render trace                 | Recovery presentation           |
| A6  | P2       | Unsent drafts are lost on a full reload                             | Browser + documented boundary          | Recovery/product decision       |
| A7  | P2       | Evidence can be easier to read and revisit                          | Measured + source review               | Existing Ask UI slice           |
| A8  | P2       | Answer reuse and structured reading need a deliberate contract      | Source-backed opportunity              | Optional functionality          |
| A9  | P2       | Attachment blockers and source precedence need clearer presentation | Source-backed design review            | Composer/document work          |
| A10 | P2       | Visible history is larger than generation context                   | Source-backed limit                    | Continuity/product decision     |
| A11 | P3       | History rows prioritize secondary actions over identity             | Screenshot + source                    | Existing Ask UI slice           |
| A12 | P2       | Mobile focus and announcements need assistive-technology testing    | Source-backed risk, not proven failure | Accessibility                   |

### A1 — Reload needs an authoritative read

`packages/website/src/components/dashboard/ask-grove.tsx:397–486` calls `api` from
`openChat`, then seeds the returned conversation into the cache.
`packages/website/src/lib/workspace-cache.ts:361–374,507–508,513–545,1227–1230`
routes that GET through a QueryObserver with a 15-second freshness window.

After an admitted synthetic turn was stopped, **Reload conversation** left the
network-read count at **1 → 1** and reused the earlier ready snapshot. The local
unconfirmed message remained. A full browser reload read the authoritative pending
turn. Clicking Reload again during the freshness window stayed at **2 → 2**.
This is a recovery-action defect, not evidence that every normal cached read is wrong.

**Plan:** give explicit reconciliation an account-scoped network read/refetch,
while retaining shared request deduplication, cancellation and access-loss clearing.
Do not globally disable the workspace cache. An uncertain send must retain its
original turn ID, question, source selection and document revision until reconciled.

**Acceptance:** committed-but-response-lost, not-admitted, pending, failed, ready,
deleted/forbidden and concurrent-tool-change cases. Assert a fresh read actually
happened, not merely that a button click resolved. Repeated reload must neither
extend stale recovery indefinitely nor dispatch new paid work.

### A2 — Separate local sending from persisted execution

`ask-grove.tsx:168,185–195,397–470,1026–1053` derives progress polling from local
`pending`. Opening a persisted pending turn does not set that state. Its error-style
panel says to reopen the conversation while offering **Try again** and **Reload**.

In the replay, after full reload showed the pending turn, the authoritative fixture
was changed to ready. No additional conversation read occurred over 2.4 seconds
(longer than the active reply’s 2-second polling interval); the result stayed absent.
Another full reload displayed it. This proves the client observation gap, not that
a cancelled real provider request necessarily continues running.

**Plan:** distinguish `sending/unconfirmed` from the server’s `pending/ready/failed`
state. Observe a reopened pending turn with bounded backoff, visibility/offline
awareness and a deadline. Polling observes durable state; it never executes work.
Before resending, reconcile whether the existing operation is already active or
complete. Keep reads usable when generation is unavailable.

**Acceptance:** reopen while active; navigate away/back; offline/reconnect; hidden
tab; expired lease; simultaneous tabs; already-completed replay; access revocation.
No duplicate provider dispatch, timer-based fabricated progress or infinite polling.

### A3 — Design the reading budget, not just the composer

The ready 320×480 replay has **32px** of conversation viewport for **409px** of
content; its 141px composer starts at y381.5 and extends below the visible window.
At 390×700 the same ready conversation gets 265.5px; desktop gets 528.5px.
With one selected source, Markdown controls and a five-line draft, the 390px
composer is 498px tall and the remaining reading region is again 32px. This latter
capture is an empty conversation with draft controls, not a populated-answer test.

Owners: `src/app/app/workspace.css:546–628`, `exploration.css:607–614` and
`ask-composer.tsx:138–333`. Attachment layouts also have a distinct ≤480px fallback
in `ask-documents.css:79–101`; test that separately rather than assuming equivalence.

**Plan:** compare a single-scroll short-window layout with a compact docked composer.
Keep a practical reading minimum; collapse secondary formatting/file utilities,
not source scope, attached-file blockers or consent. Bound chip and textarea growth
with clear expansion. Keep Latest reply from covering text/citations; do not add
large permanent blank reservations. Preserve normal desktop reading measure.

**Acceptance:** ready multi-turn conversation, long draft, 12 pins, attachments,
error receipts and open tools at 320×480, landscape, tablet, zoom and real keyboard
resize. Every passage and Send/Stop must be reachable with stable focus/scroll.
Choose the exact minimum after comparing prototypes; 32px is the observed problem,
not a justification for an arbitrary universal fixed height.

### A4 — Request-bound generation is not durable queued work

`packages/api/src/app.ts:2166–2175` awaits `conversations.turn`.
`lib/memory/src/conversations.ts:496–685,1041–1186,1319–1528` reserves a turn/lease,
executes planning, retrieval, research and generation, then commits the result.
It already uses short transactions and rechecks versions/settings/scope; do not
remove these safeguards. The API supplies a request signal and deadline, with
90-second default interactive capacity; the website proxy allows longer turns.
A persisted pending row and lease do **not** themselves provide worker dispatch.

**Plan:** migrate long-running reply/research work onto Grove’s existing
PostgreSQL outbox, queue and worker stack, not a second queue/service. Commit the
command and work record atomically before acknowledging acceptance. Queue opaque
work IDs only; keep scoped inputs in authorized durable storage with explicit
sensitive-staging encryption, retention and erasure rules. Reuse generation slots,
spend accounting, completed-operation reuse and provider/configuration fences.

Persist truthful queued, processing, backoff, lease-recovery, failed, uncertain,
cancelled and completed outcomes. Preserve uncertain provider acceptance: reconcile
instead of blindly redispatching a paid/non-idempotent call. Recheck authorization,
tenant, lifecycle/tombstones and lease before every effect and publication. Stop
intake and drain on shutdown. Cancellation must state that already transmitted
data cannot be recalled. Explicit Apply remains a separate authorized mutation.

**Gate:** separate architecture/API/schema approval and forward-only rollout plan.
Prove crash-after-admission, confirmed publication, broker outage, lost response,
expired/stale workers, cancellation, reinstall/restore and deletion/privacy races
with disposable real services. No migration or worker implementation in this PR.

### A5 — One error, one recovery owner

`ask-grove.tsx:602–637` stores the same failure on the turn and as `actionError`;
`:1031–1054,1080–1091` renders both. The synthetic timeout appears twice, with
**Try again**, **Reload conversation** and a second **Reload** competing for space.
At short heights, extra error chrome takes space directly from the reader.

**Plan:** turn-specific failures stay beside that turn. Conversation-load failures
belong to the reader; Apply/Undo failures belong to their preview; tool saves and
attachments keep their own recovery. Use an explicit presentation state instead of
inferring the next action from one generic string. Optional diagnostics belong
behind disclosure and must not contain prompts, note bodies, filenames or secrets.

| State                                | Proposed primary action               | Must preserve                                                            |
| ------------------------------------ | ------------------------------------- | ------------------------------------------------------------------------ |
| Lost response / acceptance unknown   | Check reply                           | Original operation identity; do not label it definitely failed           |
| Persisted pending / busy             | Observe or check status               | Existing work; do not immediately offer a competing generation           |
| Definite retryable reply failure     | Try again                             | Same unchanged turn ID, scope and document revision                      |
| Source/document/settings conflict    | Review sources or choices             | Draft and rejected selection; never broaden silently                     |
| Allowance exhausted / saturation     | Show known reset or wait action       | Distinguish usage limit from temporary capacity; never invent reset time |
| Unauthorized / unavailable chat      | Sign in or leave inaccessible content | Clear revoked cached content, not an endless retry loop                  |
| Invalid response / transport failure | Short recovery message                | Safe technical detail separately; no raw parser dump                     |

`DashboardApiError` retains code/status but the generic adapter ultimately displays
`Error.message`; an HTTP code alone cannot settle acceptance. Review actual error
contracts before mapping them. Do not automatically retry all 409/429/503 responses.

### A6 — Draft recovery is a privacy decision

`workspace-search.tsx:25–57` stores Ask sessions in a React-owned Map. The replay
typed an unsent draft, fully reloaded, and found an empty input. This matches the
existing [documented boundary](../explicit-context.md#reviewed-changes-and-recovery),
not a regression in saved conversation history. Markdown/preview mode is also local
composer state rather than part of `AskSession`.

**Plan:** first make the boundary understandable without a permanent warning wall.
If durable draft recovery is approved, reuse the established account/session-owned
device-copy preference and erasure model, adding explicit Ask scope rather than
silently persisting every prompt. Preserve format, source IDs, current chat and
uncertain turn identity. Respect opt-out, sign-out, account changes and tombstones;
never restore erased context. Warn about leaving only when necessary, not on every
safe in-app transition. Device recovery is not a server-saved question.

**Acceptance:** reload/crash, private mode/storage denial, full quota, two accounts,
two tabs, sign-out, cleared device data, expired/deleted sources and first-send races.

### A7 — Evidence should be direct and consistently readable

`ask-grove.tsx:1401–1492,1593–1652,1657–1779` splits saved-note, document and web
evidence into different presentations. Numeric note citations measure 24×24px with
10px labels (`exploration.css:697–711`). Existing supporting-note rows are a useful
larger target and source inspection already restores focus. Keep both routes.

**Plan:** one consistent evidence summary with distinct note/document/web identities,
titles and provenance; retain claim-level references and exact versions. Improve
touch access without overlapping invisible targets or disrupting text selection.
Expose changed/unavailable/partial evidence clearly, and differentiate “provided”
from “cited.” A stale earlier answer currently cannot use the last-turn-only
Refresh sources action; design an explicit repeat-in-new-turn path that preserves
any newer draft. Do not silently overwrite old answers or incur fresh work.

WCAG 2.2’s [minimum target criterion](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
has spacing/equivalent/inline exceptions. A measured 24px citation is not by itself
a conformance failure. Larger touch rows are a usability recommendation.

### A8 — Reuse answers without weakening grounding

Ordinary `message`, note/web statements and document statements render as plain
paragraphs (`ask-grove.tsx:1400–1487`); Markdown is used for questions and proposals.
The answer has no dedicated Copy action. Asking for a new note already creates a
reviewable proposal; do not describe note creation as absent.

**Plan:** start with **Copy answer** (including stable source labels/links), with
clipboard-denied manual fallback that preserves selection. Consider **Use in draft**
and **Save as note…** as explicit review actions, never auto-saving model output.
For lists/code/tables, prefer validated answer blocks with references attached to
each block over blindly parsing arbitrary model Markdown. Disallow raw HTML,
unverified links and active checkbox writes in answers. Preserve source order,
quotations, readable code overflow and keyboard-copy affordances.

**Decision gate:** output schema/export compatibility and citation placement.
Editing/resending a past question should create a new turn, not silently mutate
history; branch/regenerate/version-selection UX needs a separate product decision.
Public chat sharing, unrestricted uploads, image/voice input and model pickers are
not recommended as the first slice and need separate privacy/cost justification.

### A9 — Explain blockers where Send becomes unavailable

`ask-documents.tsx:35–53,247–353` blocks Send on unavailable lists, pending uploads
and non-ready documents. Failed files may offer Retry reading even while the common
copy says Remove to continue. `ask-grove.tsx:1145–1152` combines these blockers with
tool-save uncertainty and empty explicit selection; a disabled arrow alone does
not identify which one applies. This is a source-backed presentation review, not
a reproduced upload/consent failure in the new replay.

**Plan:** a compact, stable composer status naming the current blocker and one next
action. Show truthful upload/queued/reading/failed states from persisted work.
Keep attachment identity and Remove/Retry accessible when utilities collapse.
Strict selected-source mode excludes existing attachments and web tools; surface
that precedence near the selected sources rather than implying the files were read.
Never auto-enable tools or accept a document simply to make Send appear instant.
Retain the distinction between generated notes, full extracted-text import,
accepted private originals and removal versus erasure.

### A10 — Make bounded continuity predictable

The service admits at most **100 turns** and provides the latest **eight ready
turns** as prior conversation context (`conversations.ts:556–560,644–657`). Strict
selected-source mode excludes that history; retrieval may still find relevant
notes. The visible conversation is not a promise that every earlier message reaches
the model. History search matches titles/questions, not arbitrary answer text.

**Plan:** quiet near-limit guidance with an explicit new-chat action that preserves
the draft and lets the user confirm scope. Explain bounded context in help and when
it affects a follow-up. Explore a reviewed context handoff rather than claiming
unlimited memory. Any rolling summary needs tenant/source-version/erasure fences
and an approved durable worker design; do not add a hidden summarization job.
Benchmark a full 100-turn chat before introducing virtualization or turn paging.
Any performance change must retain selection, anchors, citations and screen-reader
reading order. No performance regression is claimed from this small fixture.

### A11–A12 — History hierarchy and accessible interaction

The 320px history capture wraps its title into three lines beside Current and
Delete (`ask-history.tsx:150–212`). Favor title/recency, move secondary actions into
a compact separately named menu, retain explicit deletion confirmation and return
focus. Conversation rename and answer-text search are candidates, not existing
contracts to imply; both require API/search/privacy scope decisions.

`ask-composer.tsx:87–89` focuses the input whenever it becomes enabled, without a
coarse-input check. Test unwanted soft-keyboard opening and focus theft after
recovery; the replay does not prove a real-device failure. Keep explicit keyboard
entry and IME guards, rather than removing focus universally. Plain touch Enter
inserts a newline, while the normal hint still says Shift Enter; use input-appropriate
help without relying solely on primary-pointer classification on hybrid devices.

The entire conversation is a polite live log with nested status messages
(`ask-grove.tsx:873–890`). Verify that updates announce one useful state/result,
not the whole transcript, duplicate errors or repetitive progress. Test VoiceOver
and NVDA, focus return, 200%/400% zoom, forced colors and reduced motion. Automated
axe/DOM checks cannot settle this. Use the [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md)
as a review checklist, subject to Grove’s own copy/privacy contracts—not as evidence
that a specific assistive-technology failure occurred.

## Proposed sequence and approval gates

| Candidate slice           | Scope                                       | Approval / completion gate                                                                            |
| ------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Recovery correctness      | A1/A2, then A5 state-owned recovery         | Test-first fresh-read, uncertain-send and resumed-pending cases; preserve IDs, auth and source fences |
| Existing Ask UI slice     | A3/A7/A11; consume accepted shared controls | Keep its no-provider/API-change boundary; compare short-window prototypes and matched evidence        |
| Composer/draft continuity | A6/A9/A12                                   | Approve Ask device-copy/privacy scope; prove draft, attachment, focus and status transitions          |
| Answer utility            | A8, bounded A10 guidance                    | Approve copy/save/format contract; preserve citations and explicit write review                       |
| Durable replies/research  | A4; any later summary/streaming work        | Separate schema/API/worker/rollout design and real-service fault tests; no second queue               |

These are proposed work boundaries, not five newly authorized PRs replacing the
previous UI plan. The owner should decide the first recovery scope, the short-window
layout, draft persistence and answer-format/save behavior before development.
No new onboarding wizard is needed. Reuse authorized defaults and a real Settings
page; Settings remains last in navigation.

The first recovery slice can stay client/cache-only and should not wait for the
worker migration. Durable execution is the larger cross-service change and must
not be used to justify an omnibus rewrite. Shipping bounds and evidence should
remain independently reviewable for each slice.

## Verification plan for later development

1. Reproduce each changed behavior before fixing it; retain the current navigation,
   tools, source/context, history, document, cache and Apply/Undo suites.
2. Add deterministic lost-response/admission, exact same-ID retry, cached reload,
   reopened pending, allowance, source/tool/document conflict and auth-loss tests.
   Fake provider failure must not be presented as live provider qualification.
3. Use disposable non-owner PostgreSQL/RLS and the existing broker for execution
   changes; exercise stale workers, duplicate deliveries, broker outages, crashes,
   retained erasure and uncertain remote acceptance. Never reset retained databases.
4. Review populated and empty layouts at the four sizes above plus landscape,
   keyboard-resized views and real zoom; test long text/code, dense history and all
   recovery states. Assert reader/control bounds, identity, focus and scroll—not
   merely text presence and zero horizontal overflow. Run Chromium/WebKit.
5. Before claiming model quality, approve a bounded synthetic corpus and spend cap:
   note-only, strict-source, unsupported action, conflicting facts, multi-turn,
   sparse/partial documents, stale evidence and incomplete research. Score supported
   claims, citation correctness, abstention and unauthorized-action avoidance; publish
   failures and denominators. Do not invent a quality percentage from UI fixtures.
6. Run the required root/site gates, artifacts, docs and relevant suites, then exact
   PR-head CI and conflict checks. Record source delivery separately from real-device,
   provider-permission and production rollout acceptance.
