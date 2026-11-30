# Files & storage

Open **Settings → Files & storage** to browse your uploaded documents, note images
and original recordings. The same view is linked from Ask Grove's attachment area,
Import notes, note actions and notebook actions. Context links filter to that note,
chat or the notes directly in that notebook; **All uploads** clears the context.
Sub-notebooks are not implicitly included.

Search filenames, current note labels, notebook names or chat titles. Results
default to **Newest first**; **Filename A–Z** and **Largest first** sort the entire
inventory, not just the current page. **Filters** reveals file type, notebook and
views for temporary uploads, files needing attention, chat-only files, Unfiled
notes and earlier-version media. Active choices can be cleared individually;
**Clear filters** keeps an explicit note/chat context, while **All uploads** exits it.
When a search has no matches, **Reset file search** clears the search and filters. If a note or chat has no files, **Browse all uploads** opens the account’s file list.
Notebook filtering includes notes directly in the selected notebook, not children.

Each row shows its size, upload date, state and number of accessible locations.
Expand with a click or keyboard for readable note labels, notebook paths and
notebook links, chat links and authorized original downloads. Locations and files
page independently in batches of 30. Earlier-version media is labelled explicitly;
original filenames were not stored for images/recordings, so those have generated
names. Unconfirmed imports have no saved notebook yet. Uploads in Ask create no
notes unless you explicitly save them.

Storage is a compact expandable band so the file list stays close to the top on
mobile. Expand **Upload storage** for retained storage, temporary uploads,
available originals and upload attempts. A short warning explains that removal
doesn't free retained storage; document expiry and cleanup timing stay visible.
Generated filenames remain on rows without a repeated filename-origin explanation.
Invalidated page cursors offer **Start from first page**;
failed reads remain distinct from empty results.

Search keeps an accessible label without repeating the page heading. A reserved
feedback line below the title and **Refresh files** keeps the action and results
in place when refresh fails. Refresh remains focusable while busy but ignores
repeat activation; paused reads show **Waiting for a connection…**. Expanded
locations reserve their own feedback row with a persistent **Refresh locations**
action so failure and recovery do not move the saved links or remove keyboard focus.
Location reads show their own refreshing/connection state and ignore repeat
activation; overlapping global and location refreshes reuse the pending read.

## Storage numbers

- **Retained storage** is the existing account safety counter: up to1GiB and
  1,000 write attempts across documents, images and original WAV recordings.
  It includes uncertain/retried writes and privately retained sources, even when
  the app can no longer open them. It is not a measured physical-object invoice.
- **Temporary uploads** counts actual staged document bytes in both import and
  chat flows, under the shared75MiB ceiling. Unaccepted uploads expire after24h;
  their bytes count until cleanup actually releases them.
- **Accessible uploads** counts currently visible source records, including drafts
  and failed/pending media reservations; the secondary byte figure includes only
  originals with an authorized download. Full-text chat conversion reuses and
  displays the same accepted original once, merging its saved-note locations.

Removing a chat attachment or deleting notes/chats revokes that access path; it
does **not** delete retained originals or refund retained budget. A separately
saved source can remain available through its note. Deleted/expired notes and
deleted chats are never reopened by this view. It is read-only: no permanent
deletion, bulk detach, reparenting or sharing changes. Read-aloud audio and export
archives are separate temporary data, not uploaded files.

The view refreshes on entry, periodically while visible, and on **Refresh files**.
Transient refresh failures keep mounted rows, expanded locations and storage values,
with visible feedback below the Files heading and a location-specific retry.
Denied or missing resources remove retained private results instead. These cached
values are not a successful live refresh.
Downloads reauthorize against the original route at request time. Account/session
switches discard the private workspace cache; data is not persisted in the browser.

## API and privacy

Owning website session only (agents, API keys and public-share visitors cannot use
these routes):

| Route                      | Result                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/files/storage`    | Conservative account budget, actual staging bytes, accessible-original bytes and visible file count                         |
| `POST /v1/files/search`    | `{ query?, kind?, sort?, view?, memoryId?, projectId?, conversationId?, after? }`; at most30 metadata rows and `nextCursor` |
| `POST /v1/files/locations` | `{ source: 'chat' \| 'import' \| 'media', id, after? }`; at most30 current authorized locations and `nextCursor`            |

Cursors bind the account, filters/source and keyset position with a signature.
Date ordering preserves database microseconds; equal dates/names/sizes have stable
source/ID tie-breakers. Sorting or changing a view invalidates an old page cursor.
The read projection uses existing tenant RLS, source and note visibility; no schema
or storage-policy migration is added. Object keys, hashes, raw staged bytes,
document quotations, unrelated chat content and foreign metadata are not returned.
Existing original readers remain the only content-download path. See
[documents](imports.md), [media](media.md) and [delivery evidence](delivery.md).

## Verification

`files.test.ts` covers the actual non-owner read projection, independent budget/
visible-byte totals, expiry/removal denial, agent/foreign-account isolation,
microsecond-safe sort/filter cursors, shared-original deduplication and paged
locations following current notebook membership. No migration or quota refund is
introduced by this view. Browser `files.spec.ts` checks empty/error/retry, denied
refresh, picker keyboard/focus, context-preserving reset and first-page recovery.
`files-recovery.spec.ts` checks pending/failure/reconnect layout, retained row
identity, search drafts, duplicate activation and location-action focus at
320/390/768/1440px, with scoped automated accessibility scans.
Review the [responsive recovery captures](design/screenshots/files-experience/README.md#refresh-layout-and-mobile-result-entry)
for the compact default view and stable failure feedback; those fixture captures
do not replace the service-backed authorization and download checks below.

Build the website, set the [disposable role URLs](development/testing.md), then run:

```sh
pnpm exec tsx scripts/testing/files-browser.mjs
```

The runner creates/removes its own `_test` database and checks real API/parser/
worker/source-store behavior at 1440/390/320px with synthetic files/identities.
`FILES_BROWSER=webkit` selects supported WebKit; `FILES_API_PORT` and
`DASHBOARD_TEST_PORT` override its loopback ports. Verify collapsed storage,
location search, whole-inventory sorting, byte-identical originals and removed
source concealment. [Captures](design/screenshots/files-experience/README.md) are
dated evidence, not a live account inventory.
