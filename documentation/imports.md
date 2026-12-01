# Import notes and documents

Browse uploaded originals, their saved-note/notebook/chat locations and account
storage in **[Files & storage](files-storage.md)**, linked from Settings, imports
and Ask Grove. Viewing files never saves or shares them.

Choose **Import notes** from **Notes → More**, **Notebook options**, or
**Settings → Your data**. The adjacent **View files & storage** link opens the file ledger.
**Import into** defaults to the current notebook, or **Unfiled** outside a notebook.
If the current notebook hasn’t loaded, uploads wait. You can choose **Unfiled**
or **New notebook…** immediately, or use **Retry notebooks** if the notebook is
unavailable. Loading the notebook list later won’t replace your choice.
Before uploading you can also pick another existing notebook or a parent for a
new one. Every proposed note starts with that
destination, even if you close the dialog and resume the import later. Upload UTF-8 Markdown (`.md`,
`.markdown`), plain text (`.txt`), DOCX or text-based PDF files.

## Review before saving

1. Upload files; preparation starts automatically. Preparation creates no library
   notes, notebooks or public links.
2. Review proposed notes. Long documents split at paragraph boundaries when
   possible, with deterministic fallback splits into review sections of up to 6,000
   characters. You can edit a proposed note up to 250,000 characters. Original bytes preserve material
   such as UTF-8 BOM and original line endings; extracted text normalizes line endings.
3. Review the destination shown on each note. **Use for all notes** replaces
   all draft destinations; apply or discard a pending change before confirming.
   You can also exclude notes, edit their content or change one destination. Save or
   discard local edits before opening Files & storage, cancelling the import,
   or closing the dialog. **Return to edit** at the top or bottom of the review
   opens and focuses the first note with unsaved edits. Unsaved local edits
   are not persisted across a browser crash; successfully saved previews are.
4. Optionally choose **Suggest organization**. This queues a bounded check using the existing generation
   provider, notebook-filing preference and generation allowance. Suggestions may
   propose topic groups/new names or choose a clear existing match using sampled
   notebook evidence. They change only review drafts, not the library. Manual import
   works without AI. Suggestions do not run external research or rewrite content.
   You may close the dialog and return while the check runs. **Check status** only
   reads existing work; **Stop suggestions** prevents later publication but cannot
   recall excerpts already sent. A result that cannot be confirmed is never
   automatically sent again. Choosing notebooks manually avoids another AI request.
5. Review the sharing notice, check the confirmation and choose **Confirm import**.
   New notebooks appear in the notebook sidebar when the import reports its first
   saved note in that notebook; no page reload is needed. Existing notes
   are never silently merged or overwritten. New names are explicitly new notebooks,
   even when another notebook has the same display name. If the review changes
   in another tab, confirm the updated version again.

Imported text immediately follows existing public-share scope on the destination
or a shared ancestor that includes it. Original files stay private and are **not** served by public note/notebook
links. Uploading notes does not transfer internal Grove image references or local
attachments; remove/replace unsupported references in the preview if necessary.

## Limits and extraction

| Limit                                  | Current value                       |
| -------------------------------------- | ----------------------------------- |
| Files per batch                        | 25                                  |
| Uploaded file                          | 3 MiB, through both website and API |
| PDF pages                              | 100                                 |
| Extracted text per file                | 1 MiB UTF-8                         |
| Proposed notes per batch               | 500                                 |
| Outstanding reviewed batch per account | 1                                   |
| Review draft lifetime                  | 24 hours                            |

PDF extraction does not reproduce exact layout. Reading order and tables may need
correction. Empty pages are called out; a mixed scanned/text PDF can produce only
partial text. Entirely scanned or password-protected PDFs are refused. DOCX extracts
paragraph text, not exact Word layout, images or embedded objects. Macro-enabled or
encrypted packages, malformed XML and excessive ZIP expansion are refused. OCR,
legacy `.doc`, RTF/ODT, arbitrary ZIP/provider exports, recursive folders and image extraction are
not supported in this release. One unreadable file does not discard usable files.

PDF.js runs outside the API request process with a 15-second deadline, a 128 MiB
V8 old-space cap and bounded output. Node permissions allow reading the parser's
own package, not application files, writes, subprocesses or native addons. Input
is bytes, never a user-supplied URL. No PDF actions/scripts/rendering or remote
asset loading are requested. The V8 heap bound is **not a total RSS guarantee**;
keep worker/container memory limits and bulk concurrency appropriate to deployment.

DOCX uses pinned `fflate`/`saxes` in the same isolated process, limited to 256 ZIP
entries, 8 MiB per expanded entry, 16 MiB total expansion and XML depth 128. DTDs
and custom entities are rejected; external relationships are never fetched.

## Ask about documents first

In **Ask Grove**, attach up to five new files per selection (25 available files per
chat). Reading starts automatically. Wait for Ready, retry a failed reading job,
or explicitly remove an unreadable file; Send never silently omits selected files.
Uploads create no library notes/notebooks and are not available to agent recall.

**Send** retains exact private originals with the chat and sends bounded passages
to the configured generation provider. The visible upload hint identifies that
AI recipient and retained originals before Send; neither fact is hidden in help.
Answers use separate document citations:
filename plus PDF page or text/DOCX part. Open a citation to inspect its extracted
passage or download the private original. Follow-ups reuse this chat's accepted
sources; another chat does not inherit them. Document turns suppress external
research server-side, even if Web search/Research are enabled.

Retrieval is lexical and bounded to 12 passages/24,000 characters per question.
Selected passages are not proof of reading every page. Partial coverage is labelled;
ask a narrower question when more detail is needed. Quotations and chunk revisions
must match the actual supplied evidence; unsupported model prose is not published
as a document fact. Scans still require OCR elsewhere.

Two save paths stay distinct:

- **Save document text…** opens the normal reviewed deterministic import, using all
  extracted chunks and the same originals, without browser re-upload or another
  original-storage write. Review destinations, edits and sharing, then confirm.
- Ask “Create study notes/a notebook from these documents” for an AI-generated
  preview, not a complete transcription. Existing Manage notes, Apply and Undo
  protections remain. Supporting document bindings commit with new notes. The
  note's **Private document sources** disclosure can download originals even after
  removal of the chat; public links never grant original access.

Ready, readable, unconfirmed direct imports also offer **Ask about these documents**.
This copies the staged original bytes server-side into an independent chat and
re-extracts them; reviewed edits are not mistaken for source text. The import review
stays available. Both copies share the account's 75 MiB unconfirmed staging ceiling;
at capacity, finish/remove other pending uploads first. Completed imports and
already chat-backed reviews do not use this handoff.

Unaccepted uploads expire after 24 hours; removal clears staged bytes and excerpts.
Accepted originals follow retained-source policy: Remove revokes chat use/access,
not physical original deletion. Deleting the chat masks its evidence and unapplied
previews. Saved notes and their separate private source links remain independent.
Account deletion disables all access. Restore replays current document removals,
clears unsent staging and invalidates old leases; it cannot resurrect revoked chat
sources or silently approve a save.

## Progress, retries and originals

Preparation and import use leased, checkpointed background work. You may close the
dialog and resume from its recent-import list. File/confirmation request identities
survive uncertain retries in the mounted dialog; a page reload finds accepted
files/batches on the server. Source uploads not yet accepted must be selected again.
The dialog distinguishes checking status, queued work, active work and stopped work.
Progress uses the task's reported file/note counts, not the number of uploaded
files when a note total is unavailable. Completion comes from the batch result.

**Cancel import** before confirmation saves nothing and clears unconfirmed
bytes/previews. **Stop import** stops remaining work; already-created notes and
notebooks remain. **Retry import** resumes a failed task without
duplicating committed records. It does not overwrite later edits or revive deleted
notes. Re-importing the same file in a new batch can intentionally create duplicates;
review the warning and exclude unwanted notes. There is no destructive batch Undo.

Confirmed source files retain their exact SHA-256-verified bytes in the existing
private source store, using separate document validation rather than image/WAV
upload endpoints. Original downloads are owner-session-only attachments, available
from import results while at least one imported note remains visible. Source
filename, page spans and normalized extraction offsets are retained with the
source-to-note mapping; reviewed note text can differ from those original spans.

Each source write attempt reserves bytes and one slot under the existing **1 GiB /
1,000 attempt** account media safety budget. Failed/uncertain attempts remain
tracked/charged; deleting notes or cancelling does not delete source objects or
refund uncertain storage. Expiry cleanup can remove only unconfirmed database
staging/previews, never retained original objects. Account deletion ends access and
clears unconfirmed drafts; authored notes/history and accepted originals remain
retained under Grove's existing deletion contract.

## API

All routes require the owning website session, not API keys, OAuth agents or public
links. Use stable UUIDs; changing the input of a replayed upload/confirmation is a
conflict. Responses use the ordinary private/no-store envelope.

| Method and route under `/v1`                     | Input/result                                                                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `POST /import-batches`                           | `{id,destination?}`; create a batch (default Unfiled). Reusing an ID with another destination conflicts.           |
| `GET /import-batches`                            | Latest 20 accessible batches                                                                                       |
| `GET /import-batches/:id?after=UUID`             | Status, `initialDestination`, files, 20 draft notes, next cursor, total/imported counts                            |
| `PUT /import-batches/:id/files/:fileId`          | Raw bytes; accurate `Content-Length`, percent-encoded `X-Grove-Filename`, lowercase `X-Grove-Content-Sha256`       |
| `POST /import-batches/:id/prepare`               | `{id}` task UUID; enqueue extraction                                                                               |
| `PATCH /import-batches/:id/notes/:noteId`        | `{expectedVersion,content?,included?,destination?}`                                                                |
| `PATCH /import-batches/:id/placement`            | `{expectedVersion,destination}`; change all draft destinations                                                     |
| `POST /import-batches/:id/suggest`               | `{id,expectedVersion}`; HTTP 202 with `{id,status,expiresAt}` after durable acceptance, not model completion       |
| `GET /import-suggestions/:id`                    | Owning session's persisted queued/processing/backoff/recovering/uncertain/completed/failed/cancelled/expired state |
| `POST /import-suggestions/:id/cancel`            | Cancel pending suggestions; retain manual choices and already-published draft results                              |
| `POST /import-batches/:id/confirm`               | `{id,expectedVersion}`; freeze and enqueue approved drafts                                                         |
| `POST /import-batches/:id/cancel`                | Stop work; keep already-imported records                                                                           |
| `POST /import-batches/:id/conversation`          | `{id,expectedVersion}`; open/replay independent chat for ready unconfirmed originals                               |
| `GET /import-batches/:id/files/:fileId/original` | Authorized private attachment; never an object key                                                                 |

`destination` is `null` (Unfiled), `{projectId,version}` (existing notebook), or
`{name,parentId:null|UUID}` (new notebook). Draft versions and destination revisions
are checked before confirmation and at Apply checkpoints. Changed/unavailable
destinations require a new review; they never fall back silently to another scope.

`GET /tasks/:id` and the existing task retry/cancel routes expose background status.
Broker/task payloads contain batch IDs, not files or note bodies. Uploads stream
under the interactive actual-byte limit; ordinary JSON keeps its 128 KiB cap.
`POST /imports` remains the compatible record-based import/connector endpoint and
is not a file-upload or binary restore interface.

Suggestion tasks use the existing enrichment lane and cross-replica provider
capacity. Their payload contains only `commandId`. `import_suggestion_commands`
retains bounded account/batch/request IDs, versions, profile, epoch, expiry and
session identity, never prompts, raw files, tokens or model output. Prose remains
in the existing authorized import drafts; there is no new plaintext prose staging.
When routing is configured, command, task/outbox and pinned routing limits commit
in one tenant transaction. A failed acceptance rolls all three back together.

Workers recheck the current account, session revocation/expiry, filing preference,
batch/source versions, model profile, restore epoch and exact unexpired task lease
before each send and result publication. Preference changes or review edits cancel
pending work even after re-enabling. Publication updates only draft destinations
and the completed command in one transaction. Saved notes/originals are unchanged.
The request expires after at most 15 minutes, earlier at session or draft expiry;
maintenance clears its retained session ID, and account erasure removes command
metadata. Reclaiming work marked as dispatched yields `uncertain`, not another
model call. Only an explicitly rejected transient provider request can back off
and retry under the existing bounded task/route allowances.

### Chat document API

All routes are owning-session-only and private/no-store, under `/v1`:

| Method/route                                                    | Contract                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `GET /conversations/:id/documents`                              | `{version,documents}` with reading/readiness and retry status                   |
| `PUT /conversations/:id/documents/:documentId`                  | Raw bytes with the same filename/length/SHA-256 headers as imports; stable UUID |
| `POST /conversations/:id/documents/accept`                      | `{expectedVersion}`; retain ready originals before Send/save                    |
| `DELETE /conversations/:id/documents/:documentId`               | Revoke chat access; retain accepted originals                                   |
| `GET /conversations/:id/documents/:documentId/passages?after=0` | Up to ten ordered passages, ordinal cursor                                      |
| `GET /conversations/:id/documents/:documentId/original`         | Authorized private download                                                     |
| `POST /conversations/:id/documents/import`                      | `{id,expectedVersion}`; idempotent full-text review handle                      |
| `GET /memories/:id/document-sources`                            | Private source bindings for generated note revisions                            |
| `GET /memories/:id/document-sources/:documentId/original`       | Independent note-authorized original download                                   |

`POST /conversations/:id/turns` accepts additive `documentsVersion`, required when
documents are attached. Keep the same version and full request on uncertain retry;
source changes require a new message, not rebinding an old turn ID. Replies expose
`documentStatements` with exact `{id,version,quote}` chunk references,
`documentSources`, `documentCoverage` and a source-revision snapshot. No storage
keys/staging enter public envelopes or prompts. Reading uses the `conversation_document`
bulk task; retry is available only for still-pending eligible files, never removed
or expired uploads. Format errors require choosing a corrected file.

## Export and recovery

Account/notebook exports include `document_binding` provenance for their exported
notes. With **Include original media**, v3 NDJSON additionally contains paged
`document_source` metadata and offset-addressed `document_chunk` base64 pieces
(at most 48 KiB decoded each). Reassembly must verify bytes/SHA-256. Export format
transport is not note content; the legacy import endpoint does not restore binaries.
Unconfirmed files/drafts and storage keys are not exported.

Account exports additionally carry accepted accessible `chat_document` metadata and
`chat_document_binding` provenance. Include original media adds
`chat_document_source` metadata and offset-addressed `chat_document_chunk` binary
pieces. Notebook exports include only sources linked to their notes, never unrelated
private chats. These binary chunk records are not extracted text passages.

Back up the original source bucket with PostgreSQL, as for images/recordings.
Recovery invalidates unconfirmed review/Apply batches and old task leases rather
than recreating notes from them. Confirmed originals and committed provenance are
retained; current account/note tombstones and revoked grants still govern access.

## Rollout and verification

Current source additionally requires **058 `20261201_058_import_suggestion_commands`**
on API and worker. Apply it through the [owner procedure](operations/schema.md),
not the online allowlist; deploy matching API/worker before the website. It creates
metadata-only suggestion work and extends the existing queue/retention controls.
It does not start suggestions or alter retained originals/draft destinations.

The earlier `20261118_045_import_destination` adds the initial destination to the
batch before upload or worker preparation. Older batches default to Unfiled;
existing draft placements are preserved.
Back up PostgreSQL and private originals together. Deploy matching API/worker before
website. Keep original storage independent from expiring export/speech prefixes;
no new source key/bucket is needed. Missing storage makes imports unavailable,
not lossy. Restore cancels unconfirmed previews/uploads and old leases while
retaining committed notes, accepted originals and current document revocations.

Verify the pinned PDF/DOCX parsers and their permission-limited child processes on
the packaged Node 24 worker. Keep container memory/bulk concurrency bounded: a V8
old-space limit is not an RSS cap. Production packaging must include the parser's
actual dependencies, including `fflate`, `saxes` and `xmlchars`; use the frozen
lockfile rather than manually reproducing versions. Verify streaming uploads
through deployed proxies separately from local source tests.

`document-extraction.test.ts`, `document-imports.test.ts`,
`document-import-migration.test.ts`, `conversation-documents.test.ts`,
`conversation-document-migration.test.ts`, conversations and recovery cover real
PDF/DOCX/UTF-8 parsing, integrity/limits, populated upgrades, non-owner isolation,
private originals, no hidden library writes, citations, explicit Apply, concurrent
acceptance/retry, removal/expiry and media-complete exports. Use only synthetic
adversarial documents and [disposable services](development/testing.md).
The suggestion command cases also cover HTTP 202/no provider call, atomic pinned
admission, tenant isolation, replay, preference/edit cancellation, session expiry,
maintenance and no redispatch after a lost lease. The scoped Chromium import suite
covers slow status, offline recovery, uncertain results, stable mounted editors and
unsaved edits at 1440/768/390/320px; it does not qualify live model quality/capacity.

[Destination picker](design/screenshots/connections-search/import.png): synthetic
1440 × 1000 Chromium dashboard fixture, based on `49022855` plus the import
changes. The open menu shows all three placement choices before upload. The
database-backed import tests separately verify the resulting saved notes.

Build the website, set its disposable database URLs, then run the real journeys:

```sh
pnpm exec tsx scripts/testing/document-imports-browser.mjs
pnpm exec tsx scripts/testing/ask-documents-browser.mjs
```

These runners create/remove only their own `_test` databases and compare downloaded
original bytes, confirmation/citations, removal and accessible 1440/390/320px states.
`IMPORT_BROWSER=webkit` / `ASK_BROWSER=webkit` select supported WebKit;
`IMPORT_WORKER_DIRECTORY` / `ASK_WORKER_DIRECTORY` select a packaged worker for
parser packaging and SIGTERM draining. Deterministic model output is not live
answer-quality evidence. [Import captures](design/screenshots/note-imports/README.md)
and [Ask captures](design/screenshots/ask-documents/README.md) retain provenance.
