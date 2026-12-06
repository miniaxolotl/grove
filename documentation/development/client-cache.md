# Workspace reads and mutations

The authenticated shell owns an in-memory TanStack Query client per Clerk user
**and session**. It is destroyed on sign-out, account/session replacement or
terminal authentication loss after the recovery attempt below. Queries, searches,
and note snapshots are never persisted to browser storage. Note drafts are
memory-only by default; explicit per-account/browser [device recovery](#device-draft-recovery)
is a separate encrypted store, not a persisted query cache. Requests use
`cache: "no-store"` and the BFF sends `Cache-Control: private, no-store`; this cache
belongs to the mounted workspace.

The same session owner retains explicit AI-preference edits when leaving Settings
for Notes and returning. Save/Discard, base values and newer edits during a save
remain distinct. Notes and preferences share one best-effort browser unload guard;
no on-disk or crash recovery is added. Terminal access loss destroys this owner.

`WorkspaceNavigationState` separately owns optional browser UI metadata, keyed by
Clerk account under `grove:navigation:v1:<account>`. Its bounded schema includes at
most 500 UUID/boolean expansion overrides, separate desktop/mobile scroll offsets,
hidden connection IDs, one outline-pin boolean and a validated notebook-display-sort
enum. It contains no names, note content, query text, drafts,
permissions or capability URLs. It survives same-account sign-out/session changes;
the shell's keyed owner prevents cross-account callbacks or reads. Browser storage
clearing removes it. Malformed, oversized, unavailable or quota-full storage falls
back to in-memory choices. This is not a persisted query cache.

Restoration reads before writes are allowed, waits for a successful notebook load,
and follows late nested-page layout for up to five seconds. User wheel/touch/pointer/
keyboard input ends restoration. Removed expansion IDs are pruned only after a
successful directory read; transient tree filtering and drag expansion are not saved.
Other notebook pickers keep their own state. No storage-event synchronization of
these preferences is promised between already-open tabs.

## Session readiness and recovery

After server authentication, the initial HTML can show the route-shaped workspace
shell without exposing private records. Client queries and actions still wait for
Clerk's user and session; the loading shell mounts neither the cache nor the editor.
`WorkspaceCacheProvider` creates a `dashboard-session.ts` transport for that exact
user/session pair. Each cache-owned JSON request waits for `session.getToken()` and
sets its Bearer header explicitly. Clerk owns token caching and expiry; Grove does
not store a second token or assume that a short-lived JWT expiry ends the login.

An explicit HTTP 401 triggers `getToken({ skipCache: true })` and one replay.
Concurrent failures share the pending refresh; requests starting during it wait,
and late 401s from the previous generation reuse the SDK's refreshed token. The
original method, serialized body, expected version, operation ID and abort signal
are retained. Network failures, permission 403s, conflicts and server errors do not
trigger this replay. Telemetry records one logical operation. Each dispatch rechecks
the browser's telemetry preference and sends opt-out if either the original request
or the current choice disallows collection. Re-enabling cannot weaken the original
request's opt-out.

Token waits are bounded to ten seconds. A thrown or timed-out SDK refresh becomes
`SessionRefreshError`, with ordinary load/save retry feedback and no automatic query
retry. Existing snapshots and drafts remain mounted; a later retry, stale-read
focus/reconnect or normal revalidation can recover. A failed save keeps its original
retry identity and newer typing. A missing token or a 401 after replay for the current
credential generation still clears private state and shows the sign-in recovery link.
A denial from an older generation, or while a newer refresh is pending, is recoverable
without another automatic replay. Malformed/empty error bodies retain their HTTP
status so they cannot bypass this policy through automatic query retries. Permission failures stay scoped
to the requested resource instead of ending the whole workspace.

Live Clerk identity and cancellation are checked around token waits and dispatch,
including before replay. Cancelling one waiter does not cancel a refresh needed by
another request. Account/session replacement disposes the old cache and fences
late replies; its draft store is not transferred to the new owner. This transport
is owned by `WorkspaceCache`; standalone dialog and binary-fetch transports have
their own request lifecycles.

## Read ownership

Ask Grove saves scratch-chat tools directly to `/ask-tools`, without creating a
conversation. Saved-chat changes use the versioned conversation endpoint and merge
only the changed default switches. Successful responses cancel held defaults reads,
adopt authoritative defaults while retaining provider availability, and invalidate
`/ask-tools` across tabs using metadata-only broadcasts. Conversation updates also
invalidate the conversation family. Preference writes share the account/session
queue; conversation creation and mutations wait for earlier settings saves even
after the original view unmounts. Session replacement fences queued writes. Failed
or uncertain writes revalidate defaults and conversations; the UI requires refresh
before sending after an unconfirmed save.

Pending conversation reads poll actual progress every two seconds and retain
the optimistic turn until the server acknowledges it. Organization Apply/Undo
invalidates active/archived notebook directories as well as note dependencies;
generic note invalidation alone does not refresh the sidebar's notebook list.
Lifecycle Apply/Undo also prunes exact note targets and full notebook scopes before
refresh. Metadata-only `memories/lifecycle` and `projects/lifecycle` broadcasts do
the same in other tabs, including offline snapshots; generic invalidation alone
would leave deleted writing visible after a failed refresh. Retained drafts block
lifecycle Apply and remain separate from these read snapshots.

Use `useWorkspaceCache()` and the query factories in
`packages/website/src/lib/workspace-cache.ts`:

- `notes(filters)` is an infinite query. All scope/filter/sort/limit fields are
  normalized into the key. Missing project means all notebooks; `null` means Unfiled.
  Cursor state belongs to that query. Refetch starts at the first page and rebuilds
  subsequent cursors; old-scope requests cannot append into a new scope.
  Hover or keyboard focus on Notes, **More → Archive**, or **Back to notes** can
  warm the first page of the default view when it has no snapshot. Navigation
  joins an in-flight read; it does not prefetch over existing pagination.
  Data Saver skips this warm-up. Scoped notebook reads are not speculative because
  they may record a visit on the server.
- `note(id)` shares complete list and mutation snapshots with the reader/editor.
  Higher content versions win. Equal-version enrichment can refresh, but a read
  begun before a newer snapshot cannot overwrite it.
- `linkPreview(target)` is an explicit on-demand reader, deduplicated by kind,
  ID and exact revision. Closing its last reader cancels the transport. Resolved
  current metadata can label mounted internal links without initiating reads;
  inactive metadata expires after one minute, historical metadata on close.
  Relevant edits/lifecycle changes clear metadata before revalidation, and
  expiry, denial, deletion and session teardown fence held replies. A preview
  denial does not erase an otherwise readable archived note. Public/shared
  Markdown mounts no private query reader and never borrows this cache.
- `resource<T>(path, body)` handles projects, preferences, models, usage, connection
  metadata, briefs, revision history and conversations/search. POST search is a read.
  Conversation history uses `/conversations/search` with a separate infinite-query
  key per query; POST remains a read and sends cancellation through the transport.
  Deletion immediately removes the conversation from every cached history page,
  including inactive searches, before background revalidation.
- `relationships(filters)` owns canonical connection pages, normalized graph
  endpoint sets and cursor retries. The Linked notes toolbar button fetches nothing until opened; the panel
  reads batched titles/evidence rather than making per-note title requests. Fresh
  reopenings reuse those pages. Pending processing polls every 15s for up to two
  minutes while visible; ordinary freshness is 15s.
- `fetch` / `fetchNote` support imperative consumers with a temporary observer.
  Consumers share a miss; leaving one consumer does not cancel another's request.
  Pass a consumer signal so its subscription is released on departure.

Fresh windows: notes 30s, text/search queries and conversations/usage 15s,
projects 120s, preferences/models/connections 60s. Inactive entries expire after
five minutes (one minute for searches), with at most 200 inactive snapshots.
Active pagination is retained. Focus/reconnect refresh stale observers; visible
workspaces refresh active reads every 60s for agent changes. Pending note processing
polls every five seconds for up to two minutes from observation, with background
polling disabled. Brief reads always revalidate so server expiry/job scheduling
remains authoritative. Expiry/purge deadlines also prune cached list membership.

This is bounded revalidation, not push synchronization. Clean editors adopt newer
authoritative versions; dirty, saving and uncertain drafts retain their base and
original retry identity. A newer-version notice requires review. The reserved
save-status surface distinguishes checking from a failed refresh and offers Retry
without remounting the editor or pushing a new error panel above it. Saved refers
to the confirmed local save, not proof that no other client has edited the note.
The [freshness qualification](../design/production-reliability.md#s3-bounded-draft-safe-external-edit-freshness)
uses the existing single 60-second scheduler, not a timer per editor.

## Device draft recovery

**Settings → Account → Recover drafts on this device** is on by default for a
fresh account/browser pair. Existing off choices, sign-out erasure tombstones and
unavailable keys are never overridden. The default key is created transactionally
only while no owner choice or retained draft exists; a concurrent disable wins.
This changes local persistence, not server saves or analytics consent. The setting
and privacy policy disclose device storage and how to turn it off. The version-1 IndexedDB database
`grove-draft-recovery` stores non-exportable account/browser AES-GCM keys and
encrypted draft envelopes, not credentials, share links, search queries, media,
live promises or a permission cache. Envelope routing metadata includes the owner,
draft key and note/notebook IDs, not source text. Authenticated associated data
binds schema, owner epoch, identity, sequence, scope and absolute expiry; each
encryption uses a fresh nonce. Same-origin keys are not protection against XSS or
a compromised browser profile.

Recovery is limited to 32 live drafts, 16 MiB of envelope data and seven days from
the first checkpoint (reads/typing do not extend expiry). Active drafts are never
silently evicted. Typing checkpoints sample at 350ms while the page executes;
browser throttling, suspended tabs and interrupted transactions can extend the
uncheckpointed interval. The editor shows the actual completed checkpoint time,
not a promise that the latest burst is durable. Open **Device** beside the save
receipt for the completed **Device copy** time; **Device issue** offers export
when recovery fails. Storage/key/quota failures retain
the memory draft with export/copy guidance. Only completed transactions count as
device checkpoints; only a confirmed server commit counts as Saved.

Before dispatching a recovery-enabled save, persist the exact pending operation/input and
submitted snapshot. Recovery never sends writes automatically: the editor retains
the original retry identity, separates newer typing and requires explicit Retry.
Lost create responses reuse the same create operation; a newer authoritative
version requires review rather than silently rebasing. Daily-note dates survive
reload rather than changing at midnight.

An uncertain save shows **Not confirmed** and **Retry save**, not a successful
receipt. A clean autosaved note does not repeat a disabled Save action. Settings
keeps the device-only, seven-day and erasure consequences beside its toggle;
the info button beside **Draft recovery** opens **Privacy and limits** without
changing recovery or expanding the settings page. Turning recovery off or
deleting device copies requires an explicit confirmation with Cancel. This changes
the device choice; retention and retry behavior remain unchanged.

On open, fresh authenticated account reads, the complete state-checked paginated
notebook catalog and current note access/lifecycle checks precede decryption into
the UI. The legacy first-100 notebook list cannot establish revocation. Lifecycle
erasure obeys the snapshot version fence; known source expiry also removes its
checkpoint. Offline or uncertain authorization leaves
envelopes locked. Deleted, archived, expired, inaccessible or moved-out-of-scope
sources cannot be restored into another notebook. Transactional sequence checks
refuse cross-tab overwrites; owner epochs fence late writes after erasure. Broadcasts
carry only erasure metadata. Known note/notebook lifecycle removal erases matching
checkpoints. Disable/forget, observed sign-out/account replacement, account deletion
and terminal session denial erase keys/envelopes. Same-account session replacement
can unlock only after fresh authorization. Browser closure/offline state prevents
remote wipe; expired data is unusable and removed at the next authorized open.

Deploy the additive browser schema with the compatible recovery reader. Roll back
intake/UI without deleting retained unsaved envelopes; retain a compatible unlock/
export path. Reload/restart, lost-response retry, scope denial, corruption/quota,
expiry and erasure races require isolated-profile evidence; source wiring alone
does not establish physical crash/device acceptance.

The [isolated browser evidence](../design/screenshots/production-reliability/README.md)
distinguishes real API/RLS freshness from synthetic lost-response and local-storage
checks. Opening a fresh account/browser enables recovery; a stored off choice stays
off across reloads and other tabs. An erased account never silently resumes recovery.

Public sharing readers never use the authenticated workspace cache. Owner sharing
dialogs also read their permission/link state afresh on each open or conflict;
capability URLs stay out of workspace snapshots and cross-tab messages. Share
mutations retain their dialog-owned operation identities and version checks, while
note/notebook edits continue through the workspace reconciliation path.

## Durable changes

Use `useWorkspaceApi()` for workspace mutations. It publishes cache effects before
the caller's navigation or completion callback, including when an editor unmounts
while a save is pending. A successful operation patches authoritative records,
cancels affected reads and revalidates affected active queries. List order/filter
membership is server-owned. Note changes cover the old/new notebook, global lists,
search, briefs and history; conversation apply/undo refreshes note dependencies.
Notebook patches preserve the directory's previous freshness timestamp. A single
create response cannot become a supposedly complete project directory.
Notebook lifecycle responses contain affected notebook IDs rather than note bodies.
Archive/Delete cancels held workspace reads, prunes cached note/search/connection
sources across those scopes and refreshes active/archived directories. Cross-tab
lifecycle messages carry only action and notebook IDs. Failed/uncertain lifecycle
writes revalidate without changing the dialog's original retry identity; the reviewed
preview stays frozen until explicit conflict review. Local drafts block confirmation.
Source changes invalidate the relationship family and remove affected evidence
before late reads can restore it. Notebook edits and review/retry actions also
invalidate that family; review does not refresh unrelated note lists.

Cross-tab messages contain only resource names, note IDs and notebook scopes.
They carry no content, search text, credentials or drafts. Failed/uncertain note
writes revalidate snapshots while the editor retains its original operation ID.
New endpoint families must add their dependency reconciliation here and meaningful
race/request-count coverage; do not restore a shell-wide revision counter.

## Editing and loading

Fetched snapshots are separate from `NoteDraftsProvider`. A dirty draft keeps its
original version and uncertain save request; a newer fetched version becomes a
reviewable conflict. Later-version idempotent replay also requires explicit review.
Revalidation never silently gives that draft permission to overwrite another edit.
Row deletion holds autosave and settles uncertain saves through the same scoped
transport. A replay returning a later version keeps the original draft base and
reviewable latest version, including after cancelling and reopening deletion.
Ask Grove keeps unsent messages and uncertain-turn identities per conversation in
the authenticated session's in-memory store. History switching restores the matching
draft; the new-conversation scratch draft is separate. History opens are cancellable
and only replace the current reader after success. History search itself is transient
dialog state and does not appear in URLs or browser storage.
Exports are session-owned and retain their local snapshot through first-save routing.
Canonical editors also retain CodeMirror Undo/Redo, selection and scroll when
leaving the route. This separate session-only store keeps at most 20 editors,
each with at most 1 MiB of serialized state; it is not an unsaved-changes flag.
Restoration requires exact matching source and rebuilds extensions against the new
mount. Changed source starts fresh history. Sign-out/session replacement destroys
the store; no source or editor history is written to browser storage.
Preference forms similarly freeze their loaded base on first edit. Background
`/me` updates cannot acknowledge local changes, and a completed save acknowledges
only the submitted snapshot, preserving edits made while it was pending.

The Notes drawer/editor and secondary notebook panels load on demand, with an
in-place chunk retry. Note hover/focus can preload the reader. Canonical connections
load only on expansion; notebook connection panels are deferred too. This supersedes
the original four-worker legacy title loader. Hidden mobile notebook previews stay
idle. Keep these boundaries when
changing reader/toolbars/actions; an eager reader import in the Notes entry brings
the editor back into the initial bundle.

The installed Clerk SDK requires its UI entry for sign-in and account controls.
A `prefetchUI={false}` trial broke real sign-in and was reverted. Production-runtime
checks exercise sign-in and the account menu alongside the deferred note editor.
The two JetBrains Mono weights load on CSS demand, saving 79,396 preloaded font
bytes on Notes. Notes uses the existing system interface font. The self-hosted
Space Grotesk preloads and adjusted fallback metrics are scoped to public and
authentication layouts, not the authenticated notebook.

Deferred views share a quiet `LoadingState`. Drawer loading, recovery and ready
content use the same width. Retry returns focus to the dialog's close control before
replacing its button; the ready compact toolbar receives that focus as the temporary
header retires. Placeholders are static and decorative;
their short status labels remain available to assistive technology.

The library presents a count only after receiving a snapshot. A sustained background
refresh appears in a reserved status slot beside that count. If it fails, the same
slot offers Retry while existing content and selection remain in place. Initial-read
and mutation failures retain their full error feedback. Keyboard retry keeps focus
on the summary while the status changes.
An interrupted next-page read retries its cursor rather than restarting the list.
When composing other library-chrome changes, preserve the `.library-sync` reserved
slot and `.library-summary` focus target; they prevent refresh feedback from moving
existing notes or losing keyboard position.

## Checks

Session recovery uses held/rejected/null token promises, expired Bearer responses
and account/session replacement in actual components. Initial reads wait for a
token; concurrent 401s share one forced refresh. Replayed saves retain exact
operation/version/body while newer typing stays a separate draft. Network/403/409/
5xx errors must not cause auth replay. A terminal denial clears private state;
refresh failure keeps useful content and explicit retry. Check opt-out headers
after token waits and forced refresh, cross-tab teardown and first-save focus.
Synthetic JWT/Clerk probes do not qualify the initiating physical Safari incident.

`tests/unit/cache.test.ts` covers ownership, cancellation, freshness/version/deletion,
expiry and retention through `pnpm test:website:unit`, without browser/server startup.
`tests/client-cache.spec.ts` uses actual workspace components
for navigation, retained drafts, cross-tab changes, linked titles and request counts.
The existing workspace suite covers mutations, conflicts, pagination, keyboard,
accessible dragging, focus, mobile geometry and telemetry privacy.

`tests/real-router.spec.ts` runs production route components in an isolated Next
application with a test-only synthetic account alias and intercepted HTTP data.
Playwright builds/starts that fixture separately from the production app, without
changing production authentication. It verifies quick-open Back/Forward/reload,
row focus, notebook/note titles, exact chat entry and canonical editor selection/
Undo through Settings and Back. These are real-router checks, not live Clerk or
physical-device acceptance.

Production Next/Clerk measurements and the deterministic CI entry budget are
documented in [performance verification](../../scripts/performance/README.md).
