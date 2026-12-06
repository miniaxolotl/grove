# Notebook organization

The owner-only catalog and atomic parent/order API support the shared **Organize**
interface from the approved [organization plan](https://github.com/miniaxolotl/grove/pull/138).
Emulated/browser checks are not a claim
that the owner's reported physical-phone gesture failures are repaired.

## Find a notebook in a picker

In Ask Grove, open **Look in notebook** and type any part of a notebook name
or its path. For example, `stud` finds both **Field studies** and **Field
studies / Interviews**. The same filter is available in workspace search,
note and file filters, note properties, move destinations and import pickers.
Each picker keeps its own choices, such as **All notes**, **Unfiled** or
**Top level**.

Use the arrow keys to browse matches and Enter to choose one. Filtering or
browsing does not change the current scope. Escape or **Back**
returns to the control with the previous selection; an enclosing dialog stays
open. See the [Ask Grove example](design/screenshots/dropdown-contrast/ask-notebook-filter.png).

## Organize in the website

- Open **Organize** in the sidebar’s Notebooks heading. On a phone, first open
  **Grove navigation** from the compact scope button. The heading links to the notebook manager;
  the plus button creates a notebook. Organize selects the current
  notebook when there is one; otherwise choose from the tree. The manager’s
  **Organize** button and a row’s **Rearrange notebook** action also open it.
  Focus starts on the dialog title, so typing is optional. Close or Escape
  returns to the opener. Changes save immediately.
- Tap a notebook’s row or press Enter to open its placement menu. Keyboard users
  can also press Down Arrow to focus the first action. The button’s accessible
  name includes its path; an unfiltered row also describes its sibling position.
  **Move up** and **Move down** appear only in available directions. **Move out**
  places a nested notebook after its former parent. **Move to…** opens the
  destination and exact position chooser.
- **Move notebook** in any notebook menu opens the same searchable destination
  chooser. Select Top level or another notebook, then choose At the end or an
  explicit before/after sibling position. The source and its descendants are not
  offered as destinations. Search matches full ancestor paths, displayed below
  destination names. A preview retains the chosen destination and position even
  when search hides its row. From Organize, Cancel, Close or Escape in the chooser
  returns focus to the notebook row with the search intact, or to search if the
  row is no longer visible.
- Filtered Organize lists omit adjacent Move up/down until the search is cleared;
  a filtered list is not the complete sibling group. Archived notebooks remain in
  their separate list with Restore/Delete, not ordering controls.
- The manager has one row menu, one count and a full-width search. **Notebook display
  order** in the manager and explorer offers Saved order, Name A–Z/Z–A and
  Newest/Oldest created. It sorts siblings within the complete authorized catalog,
  preserving hierarchy and stored positions. The account-scoped display choice
  survives reload; **Organize** always shows saved manual order. Rename keeps order;
  new notebooks append. Long manager titles wrap to two lines with the full name
  retained in their link's accessible name/title.

- With a mouse, drop onto a highlighted notebook row to move inside it; drop on
  the insertion line to move before or after a sibling. For keyboard nesting,
  press Space on the grip, use the arrow keys to choose a destination, then Space
  to drop or Escape or Tab to cancel. On touch, hold the grip to lift, then drag to a
  notebook row or the destination tray. The floating preview follows the contact
  and sits above it when there is room. Targets use a background highlight without
  a coloured left border; sibling placement keeps its insertion marker. The grip
  stops native scrolling; the rest of the
  row keeps vertical scrolling and pinch zoom. Tap or click the folder control
  to open **Organize**, including for exact sibling placement without dragging.
  Release on the highlighted destination to move. Releasing outside it or over
  **Drop here to cancel** cancels without a move. Covered rows cannot receive drops.
  During a drag, mobile navigation keeps its height while hovered notebooks expand
  or their pages load, so the dialog does not recenter beneath the held contact.
  Its usual sizing returns when the drag ends or is cancelled.

Creation sorting uses each notebook's actual immutable creation date. Older servers
may omit it; undated notebooks sort last in either direction. There is no notebook
edit timestamp, so Grove does not offer an invented edited-date sort or infer one
from child notes.

Only visible rows offer placement actions. If no notebooks match, clear the
search using the button in the search field; focus returns to the field.
Reopening Organize starts with an unfiltered list. The destination chooser keeps
its action footer reachable while destinations and supporting information scroll.

Every owner tree uses a complete catalog scan before presenting destinations.
Partial scans never replace the last complete snapshot. A changed scan restarts
once; failed/repeated/malformed pages require retry. Save, lifecycle and same-account
cross-tab notifications invalidate the complete catalog. Archive/delete immediately
remove affected rows from cached catalogs and source views while they refresh.

In the explorer, only the notes inside an expanded notebook load in batches
as you scroll. Notebook rows and move destinations still use the complete
directory; scrolling never changes the hierarchy or the available destinations.

An uncertain organization response freezes new moves and offers **Retry same move**
with its exact operation ID and body, even if the originating view closes. Moves
reorder the tree instantly and settle in the background; a failed or conflicting
move snaps the tree back to the saved order and keeps the existing
review/retry flow. An
accepted response is reconciled from a fresh catalog, never installed as an old
replayed row snapshot. A conflict requires **Review latest layout**, which resets
the open chooser before a new intent. Undo uses the saved response's exact state
and inverse placement; a later layout change blocks it rather than silently rebasing.
Retries/Undo live only in the authenticated workspace session, not persistent storage.

If a newer invalidation cancels the read reconciling a successful move, the UI
joins/restarts the catalog read once. This is a bounded read retry, not another
organization operation or an Undo rebase. Other refresh errors remain visible.

## Custom note order

Notes have independent owner-only arrangements for **All notes**, **Unfiled** and
each notebook. Open **Arrange notes** beside the count; in All notes, first
select **Custom order** in Filters. The
dialog reads the complete scope progressively, without applying library search,
kind or tag refinements. Drag a handle to the indicated position, or tap it for up,
down, start and end. During a drag, Escape cancels the move; press Escape again
to close Arrange. After a move, focus follows the note to its new position if
it is on a loaded page. Load another page before moving across an unloaded adjacent position.
Display date/title sorts never rewrite these arrangements.

New notes append. Moving a note appends it in its new container and preserves its
separate All-notes position. Archive retains rank for restoration; deleted notes
remain absent. Ordering metadata is separate from source/revision history and does
not queue inference, change note versions or consume AI allowances.

`sort: "custom"` list responses include an opaque `orderState`. Owning sessions can
POST `/v1/memories/:id/organize` with `operationId`, `expectedVersion`,
`expectedState`, optional `projectId` (omit for All notes; null for Unfiled), and
one optional `beforeId`/`afterId`; omit both to append. The source and anchor must
be current, active notes in that exact scope. No permission or filing changes occur.
API keys/OAuth cannot read or change custom ordering.

Writes serialize under the existing account lock and return `{ id, state, undo }`.
Exact lost-response retries reuse their operation ID and body; changed payloads
conflict. New moves stop until an uncertain response is reconciled. A changed
scope/order/source requires review rather than rebasing the original intent or
Undo. Private retry state remains in the current workspace session, not on disk.
Custom page cursors reject changed membership/order instead of mixing snapshots.
An excessively dense insertion is refused atomically before its decimal key can
outgrow the bounded cursor; other positions, including start/end, remain available.

Private NDJSON exports include versioned `customOrder` decimal strings, never
lossy JSON numbers. Account exports include All-notes and container ranks;
notebook-scoped exports include only container ranks. Reordering invalidates an
existing export. This is portable order evidence, not a new backup-import or
deleted-note restore feature; ordinary source imports create new notes at the end.

The forward-only **051 note-order migration** must precede the new API/worker code.
It adds tenant-RLS-protected sparse rank overrides, deterministic creation/ID
defaults and append behavior for legacy create/move writes. Existing content and
revisions are not rewritten; runtime readiness rejects an older schema. Populated
upgrade, real API/worker-role isolation, full-result cursor, replay, move/archive
and export tests are in `note-order-migration.test.ts` and `note-custom-order.test.ts`.
Source/browser tests are not deployment or physical-device acceptance.

## Complete owner catalog

`GET /v1/projects/catalog` requires the owning website session. It accepts:

- `status`: `active` (default) or `archived`.
- `limit`: 1–200, default 200.
- `cursor`: the exact `nextCursor` from the preceding response.

It returns `{ items, state, nextCursor }`. Each notebook includes `position` and
ISO `createdAt` along with its existing ID, name, identity, parent, version and status. Positions are
relative to a parent; top-level notebooks form their own sibling group. Pages
order by parent (top level first), position and ID, not a flattened depth-first tree.
The owner UI must combine pages before rendering a complete tree. Parent IDs are
not cleared because a parent falls on another page.

`state` is an opaque account-bound HMAC over the monotonically increasing catalog
epoch. Cursors bind account, status and that state. A changed catalog returns 409
`notebook_order_conflict`; discard the partial scan and restart. Do not display a
partial scan as complete or accept ordering operations from a partially loaded
catalog. Page reads use the account's shared lock; writes hold its exclusive lock.

Legacy `GET /v1/projects` remains the original name-sorted, at-most-100 array with
grant-aware hidden-parent normalization. Existing paged `notebooks` MCP tools keep
their grant-scoped contract. They do not receive owner position metadata or new
organization authority. API keys/OAuth cannot call the new catalog or arrange an
account's notebook order, even with all-project access.

## Atomic organization

`POST /v1/projects/:id/organize` requires:

| Field                   | Meaning                                                               |
| ----------------------- | --------------------------------------------------------------------- |
| `operationId`           | Fresh UUID for a new intent; retain it for uncertain-response retries |
| `expectedVersion`       | Current source notebook version                                       |
| `expectedState`         | Exact `state` from the complete current catalog                       |
| `parentId`              | Destination notebook UUID, or `null` for top level                    |
| `beforeId` or `afterId` | Optional sibling anchor; mutually exclusive; omit to append           |

The response is `{ project, state, undo }`. `undo` contains the original parent
and adjacent sibling anchor. To undo, submit a **new** operation ID with `undo`,
the response's `state` and `project.version`. This is not deletion Undo. If another
catalog change happened, return 409 and require review; do not fetch a fresh state
and silently replay the old Undo against it.

All source/parent/anchor notebooks must be active, visible in the same account and
current. Anchors must belong to the destination group and cannot be the source.
A notebook cannot move into itself or a descendant. Source parent changes and
sibling positions commit together under the existing account write lock. Notes,
subtrees and their IDs are not rewritten. Parent access still grants no child
access; ordinary sibling ordering never changes sharing permissions.

One valid request either applies once or makes no change. Reusing its operation ID
with another payload returns 409 `operation_conflict`. Exact replay returns the
stored result before state validation, even after the first result was lost. A
replayed result can be older than the current catalog; consumers must reconcile
from a fresh catalog rather than overwrite newer rows with it.

Positions are integer ranks; only the destination group is compacted. Existing
groups backfill in stable name/ID order. New notebooks and legacy reparent writes
append without supplying new fields. Renaming preserves position. Same-parent
ordering does not bump the notebook content/source version, account content
version, AI job queue or usage. The separate catalog epoch changes even when
later operations return to identical positions, preventing ABA/stale Undo. No-op
placement leaves ranks, versions and state unchanged.

## Archive, export and recovery

Archive retains position. Archived notebooks cannot be arranged until restored.
If an archived rank collides with a later active position, restore retains it and
ID is the deterministic tie-breaker. A later explicit organization compacts the
affected group; no retained record is erased.

Private notebook/account NDJSON exports include position. Existing export-version
invalidation fences an export when ordering changes; it cannot mix old/new ranks.
This does not add a general notebook backup-import UI: existing source imports
keep their current contract and newly created notebooks append. A full database
backup retains positions. Restore reconciliation preserves the backup's authored
layout, clears operation receipts as before, and raises the catalog epoch above
both backup and current authority. Pre-restore cursors/Undo cannot become valid
again, even if restored positions match an old layout.

## Rollout and verification

Forward migration `20261025_035_notebook_order` adds positions, the catalog epoch,
an order index and tenant-scoped compatibility/invalidation triggers. It creates
no new tenant table or permission. It follows document 032, cache 033 and reports 034;
inspect actual source/applied history using [schema upgrades](operations/schema.md).
Runtime readiness requires both new columns. Preserve project IDs/names/parents/
versions, notes, grants and provider usage across backfill; only derived export
invalidation counters may advance. Deploy compatible API/worker before the UI and
keep additive ranks/epoch on rollback. No provider or billing flag is required.

`notebook-organization.test.ts` exercises complete paged discovery beyond100,
parent preservation, atomic nesting and reordering, source-version stability,
retry/replay, concurrent changes, stale Undo/ABA, strict HTTP validation,
archive/delete handling, export and owner/tenant denial. The populated migration
test preserves all earlier project/account columns except the existing derived
export invalidation counter. Recovery tests require a fresh catalog epoch.
All fixtures use disposable PostgreSQL and non-owner API/worker roles.

Use actual components/production CSS with a real disposable API and a complete
500-notebook catalog for reorder/nest/unnest/Undo, both-entry lost-response exact
retry, explicit conflict review and stale Undo refusal. Confirm unchanged note
scope/version. Check 1440/390/320px, short windows, selected-row visibility, empty
search recovery, placement preview and Cancel focus; footers stay reachable while
the body scrolls. Separate full-catalog functional checks from filtered dialog
accessibility. Restart the fixture after rebuilding its CSS.

**Qualification limits:** intermittent full-catalog WebKit busy/pointer/Undo results
remain unexplained despite passing isolated repeats. An existing phone WebKit
archive/draft journey could not reach Manage notebooks; Chromium passed. Physical
iOS/Android drag, scrolling and note-swipe failures are not qualified as repaired.
Use native tap for touch submissions and record pointer/request evidence before
claiming a gesture/state repair. Historical results are in the
[organizer gallery](design/screenshots/notebook-organizer/README.md).
