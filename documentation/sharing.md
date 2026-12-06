# Shared notes and notebooks

Owners can share saved notes and notebooks with anyone who has the link. Readers
see **live saved content** without signing in. The note text is always read-only.
The reader labels the page as a shared note or notebook. Shared notebooks list
sub-notebooks and notes separately, and a note opened from the list links back to
the shared notebook.

**Read only** is the default for new and existing links. **Read shared comments**
also shows the note's shared discussions. **Add comments and replies** lets a
signed-in reader post under a public name they choose. A link never exposes
the owner's [private passage comments](structured-documents.md#private-passage-comments).

## Shared discussions

Open **Comments** beside the update date or use a marked passage's comment
button. Select text before opening Comments to start a passage discussion;
without an exact selection, **Add comment** starts a whole-note discussion.
The composer shows which passage or note will be discussed before posting.
Changed passages keep their excerpt without jumping to guessed text. One
discussion opens directly; multiple discussions are listed by opening message.

The audience follows the **note**, including future discussion-enabled links.
An independent notebook link can therefore show comments started from a direct
note link, and vice versa. Replacing or revoking a link ends access through its
old URL; a new discussion-enabled link to the same note sees the retained
conversation. Disabling comments on a link does not delete messages.
If a link changes to **Read only** while the panel is open, the reader rechecks
the note and closes its comments. If the link itself is revoked, the note is
unavailable.

Authors can edit or remove their own messages using a posting-enabled link.
Removing a message leaves its replies in place. Owners can remove messages,
delete a discussion, or resolve and reopen it. Resolved discussions can be
read but cannot receive replies. The public name appears with the message;
the response does not include the author's account ID or email.

See the [reader and sharing dialog screenshots](design/screenshots/shared-readers/README.md#shared-discussions--6-december-2026).

## Owner controls and lifecycle

Open **Note actions → Share note** on desktop or phone, or find **Share note**
in Commands. Notebook sharing is available in notebook options, sidebar actions
and the notebook manager.

- Choose **Anyone with the link**, then **Create link**. Existing links lead with
  **Copy link**; **Done** closes the dialog. Copy confirmation stays on the button.
- Notebook scope defaults to **This notebook only**. **Include sub-notebooks** adds
  current and future descendants. New or moved-in saved notes become visible.
- Copy/Open reuse the same URL. **Manage link → Replace link** invalidates the previous URL immediately.
  Select Restricted and **Turn off direct link** to revoke. Re-enabling makes a new URL.
- **Link expires** offers **1 hour**, **4 hours**, **1 day**, **1 week**, **2 weeks**
  and **1 month** (30 days), alongside **No expiry**. Existing links keep no expiry.
  A timed link's deadline starts when the server saves it; the dialog shows the
  local expiry date/time. Expiry applies to every note, notebook and pagination
  read. Another independently active notebook link can still provide access.
- Changing the duration on an active link starts the new duration when saved and
  keeps its URL. Scope-only saves, retries and **Replace link** keep the deadline.
  An expired link is unavailable; **Create link** renews with a new secret so the
  expired URL never regains access. Expiry does not delete the note/notebook.
- Permission changes are staged until **Save changes** or **Turn off direct link**.
  **Cancel** restores the saved settings without a write. Copy/Open are unavailable
  while changes are pending, so the current URL cannot imply unsaved permissions.
  Saves and replacement use inline feedback; a blocked clipboard selects the URL
  for manual copying. Keyboard focus stays with the completed action.
- The dialog lists covering notebook links and opens their settings. Turning off
  one direct link does not remove access through another covering notebook link.
- New notes must finish their first save. Pending saves/conflicts prevent enabling
  or replacing links; owners can still revoke during editing. Failed writes retain
  retry IDs. An uncertain write or conflict reloads current settings; if the
  read fails, **Check link status** verifies access before showing a URL or
  claiming the link is off. State reloads on every dialog open.

A direct note link exposes only that note and follows it when moved. Notebook
links follow current membership: moving a note/sub-notebook out removes that
link's access. Navigation never exposes outside ancestors or siblings.

Archived/expired notes are unavailable until restored. Deletion removes a direct
share. Disabled/deleting/deleted accounts expose no content; purging deletes share
records, operation receipts and per-link rate state. Backup recovery invalidates
**all** restored links, including links narrowed/revoked after the backup.
Already-read or copied content cannot be recalled from visitors.

Archiving/deleting a notebook includes its entire subtree and revokes direct
notebook/note links there. The public reader also excludes inactive notebooks
inside a shared ancestor's scope. Restore never reactivates a revoked direct link,
but a still-active ancestor link can cover restored descendants again. See
[notebook lifecycle](notebook-lifecycle.md).

Public responses contain saved text, content-derived title, update time and scoped
navigation IDs. They omit owner/repository identity, source/task metadata, history,
enrichment, relationships, conversations and credentials. Markdown excludes HTML
and active controls; remote images are click-to-open links. Internal note links
navigate only within this capability's scope.
Title-following `grove:title:v1` links retain their authored readable captions in
public Markdown. Public readers do not mount private preview controls, resolve
owner-only titles or use the authenticated workspace cache.
Live section links show their authored caption without expanding the source.
Sharing a destination note grants no access to its source notes.

## Public reader

The reader does not show an editing toolbar. A read-only link has no comments
entry, marks or discussion requests.

The reader keeps the saved text central, with **Notebook contents** beside a note
opened through a notebook share. The selected note is highlighted; folder links
stay inside the shared root. **Find a note** searches saved titles across permitted
sub-notebooks, including notes not loaded in the sidebar. A direct note share has
no notebook navigation or search. Phones fold navigation above the article.

Shared routes use a white reading surface and neutral selection fills. Search
results and **More notes** are text-led; arrows indicate back/next navigation,
and chevrons indicate disclosures. This styling does not change saved Markdown
or the signed-in workspace palette.

At desktop widths of 1180px and above, notebook navigation, the article and its
outline occupy separate lanes. Below that width the outline folds above the
article; its expanded list scrolls within a bounded height. Notebook navigation
folds below 1100px. Heading indentation, chapter spacing and text weight show
the hierarchy; a neutral full-row selection marks the current section, without
coloured rails or truncating authored titles. Copy controls keep their own reserved
space and remain visible on touch or keyboard focus. Notebook indexes group folders
and notes separately with aligned title/date rows, and **Find a note** beside the
notebook title. Folder and note rows use the same quiet hover/focus treatment.

**On this page** omits the repeated note title. Short outlines show their
destinations directly; longer ones offer search. With no section or list point
the outline disappears, preserving the notebook article’s leading edge. A
folded notebook list closes after forward navigation and restores on Back.
Section links preserve
existing heading fragments; copy a heading link from its link icon or the outline.
A missing section keeps the note readable and offers the outline. The footer opens
the next sibling in the public list's order, not the owner's custom arrangement.

Enhanced navigation changes the article without a document reload. Hover/focus
warms one destination in tab memory; Data Saver skips warm-up. Every activation and
history restoration rechecks live access, including when an unchanged candidate
is reused. Loading feedback appears only for slower transitions and stays inside
the article; the notebook list remains mounted. Reading, folder navigation,
pagination and section links work without JavaScript.
Navigation finishing later does not move focus or scroll away from a newer
outline or section action.

Grove's normal shortcuts apply: **Ctrl/Cmd+K** finds a note,
**Ctrl/Cmd+Shift+P** opens Commands, **Ctrl/Cmd+Alt+O** opens the outline and
**Ctrl/Cmd+/** shows available shortcuts. Up/Down moves between focused rows;
Left/Right opens adjacent notes when the reading surface has focus. Text fields,
selection, media controls and native reading scroll keep their normal behavior.
Shared routes omit the site cookie notice; visiting the main site still offers the
normal consent choices.

Expired, revoked, missing and out-of-scope links use the same **This link is
unavailable** screen and ask the visitor to request a new link from the sender.
The reader does not reveal which condition caused the denial. Temporary failures
show **Could not open this link** with **Try again**, which makes a fresh request.

All reader states use the generic **Shared with you · Grove** title and description
in HTML, Open Graph and Twitter metadata. Note titles, excerpts, capability URLs
and marketing preview images are omitted from metadata. The page sets `no-referrer`
and `noindex, nofollow, noarchive`; the HTTP privacy headers also remain in force.
See the [reader screenshots](design/screenshots/shared-readers/README.md).

## API contract

Management requires the owning **website session**, except for explicitly delegated
single-note sharing described below. API keys and ordinary OAuth grants cannot
publish content, even with every memory capability.

### Extension note links

The browser extension offers **Share** from each Search result's action menu and
reader. In Notes, open **More note actions** and choose **Share** or **Save &
share**. In the dialog, the note title expands its preview, and **Link options**
holds expiry, the URL and **Turn off link**. **Create link** or **Copy link** is
the main action, with progress in place and Escape returning to the invoking
note action. Opening the dialog does not publish. The saved note is
reloaded before an explicit Create link, with the normal target/share version fences,
expiry, replay and revocation behavior. Draft changes during saving block sharing
that older snapshot. Existing links can be copied or turned off in place. A lost
response offers Check sharing; it is not silently repeated. Clipboard failure selects
the real link under the expanded options for manual copying and never reports success.

Pending OAuth connections cannot share. **All access** preselects **Share links**
for the owner's approval; either one-notebook shortcut turns it off. Sharing
is independent of saving notes and AI writing permission. Each request
rechecks live connection authorization, `memory:read`, account lifecycle and the
note's exact current personal/notebook scope in the same transaction. Native grants
can manage only direct note links, never notebook links or inherited notebook
metadata. Removing permission/scope stops further management; it does not revoke
already-public links. Owners can always revoke those in Grove. API keys remain denied.

Forward migration `20261106_039_native_note_sharing` adds only the default-off
connection flag after `038`; existing connections, retained link secrets and RLS
are preserved. Apply it before compatible API/worker rollout. No new OAuth scope,
background service or sharing key is introduced. Link management is a bounded atomic
database operation, not remote/background work. Real sharing/provider acceptance
still requires separate rollout verification.

| Route                                                     | Purpose / request                                                                                                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/memories/:id/share`                              | Note's direct and covering links                                                                                                                              |
| `GET /v1/projects/:id/share`                              | Notebook's direct and covering links                                                                                                                          |
| `POST /v1/memories/:id/share` or `/v1/projects/:id/share` | Enable: `operationId`, `expectedVersion` (0 if no share), `expectedTargetVersion`, `includeDescendants` (default false; false for notes), optional `duration` |
| `PATCH /v1/shares/:id`                                    | Settings: `operationId`, `expectedVersion`, `includeDescendants` and/or `duration`                                                                            |
| `POST /v1/shares/:id/rotate`                              | Replace: `operationId`, `expectedVersion`                                                                                                                     |
| `DELETE /v1/shares/:id`                                   | Revoke: `operationId`, `expectedVersion`                                                                                                                      |

All return `ShareState`: availability, target eligibility/name/version, direct share
(URL only for the owner) and covering notebook IDs/names. Share versions are
independent of target versions. Non-secret receipts reauthorize and resolve the
current share on retries; stale replay cannot resurrect an older link.

`duration` accepts `1h`, `4h`, `1d`, `1w`, `2w`, `1mo`, or `null` for no expiry.
Omission on create means no expiry; omission on update retains the deadline.
The server chooses `expiresAt`; clients cannot supply an absolute deadline.
Direct state includes `duration` and ISO `expiresAt` (nullable). An expired share
has `active: false`, no owner-copy URL and no inherited-access entry. Changing a
deadline is version-checked, retry-safe and invalidates older pagination cursors.

Owner-session enable and settings requests accept `permission`: `view` (the
default when enabling), `discuss`, or `comment`. Omitting it from a settings
update preserves the saved permission. Native extension grants cannot enable
discussion access.

Apply `20261206_063_shared_discussions` before updating API/worker and website.
The migration assigns `view` to existing links and creates separate shared
message and receipt tables. The runtime has no direct access to either table.
The database function checks the live note capability for every read and write.
It returns a bounded index (100 threads) and one page of up to 20 messages;
a thread holds up to 100 messages, each up to 4,000 characters.
`POST /public/shares/:token/notes/:id/discussions` accepts only `read`.
`POST /v1/shared-discussions` accepts the token, note ID and action in its
body. Writes require a website session, its opaque discussion binding and a
stable operation ID; updates also check the observed discussion version.
Account IDs and the binding used to authorize edits are not part of anonymous
reads. Restore reconciliation preserves message removals and discussion
deletions, and invalidates restored links before they can be used.

Anonymous read endpoints:

- `GET /public/shares/:token`
- `GET /public/shares/:token/notes/:id`
- `GET /public/shares/:token/notebooks/:id`

Enhanced readers also use bounded, anonymous read-only POSTs:

- `/public/shares/:token/reader`: `kind` (`root`, `notes`, `notebooks`), optional
  `id` and signed `cursor`; returns the note, scoped navigation and folder listing
  under the same account/share locks. Up to three visited sidebar pages can be
  revalidated together using `listingFolder` and `listingCursors`. Lists keep a
  bounded window rather than retaining an entire notebook in memory.
- `/public/shares/:token/navigation`: optional `noteId` or `notebookId`, title query
  `q` (maximum 100 characters) and signed `cursor`. Search returns up to 30 scoped
  summaries, in UUID order. Cursors bind the share, query and permission version.
  Query text stays in the request body, not the URL.

These endpoints use the existing public admission and five-second statement
deadlines, not owner/session grants. Each underlying authorized read consumes public
per-link admission; a composite request takes global admission once, before its
content transaction. No external sync, job or private workspace cache is involved. The website's
same-origin `/s/:token/read` facade bounds input to 8 KiB and uses no-store responses;
it can acknowledge an unchanged projection only after the complete live read.

Notebook reads accept `limit` (default 30, maximum 100) and signed `cursor`.
Cursors bind the token digest, share/version, route and page size. Scope changes
invalidate earlier cursors; membership remains live between pages. Missing,
revoked, expired and out-of-scope resources share one 404 response. A 400 cursor error
requires restarting pagination; service errors return 503.

Public admission is separate from owner quotas: **1,200 requests/minute globally**
(including invalid tokens), then **240/minute per link**, coordinated in PostgreSQL
across replicas. Responses include 429 and `Retry-After: 60`. Forwarded IP headers
do not establish identity. Queries have a five-second statement deadline; scope is
cycle-safe; available notebook capacity follows the configured plan/grant rather
than a universal 100-notebook ceiling. Notes are
paginated in UUID order. Readers do not call Clerk/models, create sessions or
consume the owner's signed-in API quota.

## Storage and rollout

Reader navigation requires forward migration **`20261127_052_share_navigation`**
before the compatible API and website. It extracts the existing lifecycle-filtered
notebook scope for reuse by old and new readers, retaining old response shapes,
share secrets and permissions. Apply it after 051; do not replay earlier migrations.

Apply forward migration **`20261021_011_public_sharing`** with the migration-owner
role before the matching API/worker. It adds RLS-protected shares/receipts,
same-account cascading constraints and narrow security-definer readers. Readers
project permitted content directly; they never return an owner grant. Only the
API runtime may execute them. Fixed search paths put temporary schemas last.
Account locks serialize public reads with revocation, moves and deletion.

Timed links additionally require forward migration **`20261022_012_share_expiration`**
before API/worker deployment. It adds nullable duration/deadline columns and replaces
the narrow reader with a wall-clock expiry check after acquiring the account/share
locks. Existing rows, token digests, encrypted tokens and versions are preserved.
Already-applied migrations must not be replayed. All replicas must run the timed-link
implementation before exposing the matching website controls.

Set **`SHARE_LINK_KEY`** on the API only: 32 random bytes encoded as 64 hexadecimal
characters (`openssl rand -hex 32`), distinct from cursor/model keys. All API
replicas must agree. Compose and initial DigitalOcean provisioning accept it;
existing image-only rollouts preserve operator settings, so add it explicitly.
Never send it to the website, worker, browser, repository or telemetry. Without
it, the rest of Grove is usable, sharing reports unavailable, and owners can revoke.

Capabilities use 256 bits of randomness, hashed for lookup. An owner-recoverable
AES-256-GCM copy is bound to account/share identity. Keep the key in the private
secret backup. Changing it does **not** revoke capabilities: replace/revoke links
separately. With a different key, recopy is unavailable but replace/revoke works.
Backup reconciliation clears encrypted copies/digests and increments versions.

The URL remains `/s/<secret>`, with no JavaScript required to read it. This is an
opaque server-validated capability, not a self-contained signed expiry payload:
clients cannot alter its permissions/deadline, and every read checks the stored
scope, revocation and expiry. Pagination cursors are separately HMAC-signed.

Deploy API/worker after the owner migration, then the matching website. Rollback
retains the additive schema. Public routes use no-store fetches/responses, generic
preview metadata, no-index/no-follow/no-archive and no-referrer policy. They are
excluded from the sitemap. History restoration rechecks live access. Application
telemetry normalizes `/s/:token`, strips content/identifiers and blocks reader/dialog
replay. Configure edge/access logs to omit or redact capability segments in **both
`/s/*` and `/public/shares/*`**, and verify on the actual hosts during rollout.
The October 22 hosting canary appeared in Vercel request-path logs; hosting-path
redaction is not currently verified. Application filtering does not redact those logs.
See [deployment](deploy.md) and [testing](development/testing.md).

## Verification

`tests/src/sharing.test.ts` exercises two accounts and independently configured
links to the same note against disposable PostgreSQL. The
`shared-discussions.spec.ts` browser fixture covers passage selection, phone and
desktop panels, posting, retrying a lost reply response, and loss of access.

`share-navigation-migration.test.ts` verifies populated 051→052 compatibility and
runtime isolation. The sharing suite covers nested entry, title-search pagination
and query/scope-bound cursors. `playwright.shared-reader.config.ts` runs signed-out
navigation, hover validation, history, keyboard/palette, loading and no-JS cases;
set `READER_WEBKIT=1` for WebKit. These are synthetic fixture checks, not live-host
or physical-device acceptance. Extremely structure-heavy maximum-size Markdown
can still be slow in the underlying parser; representative long-note indexing does
not establish responsiveness for every possible 250,000-character document.

`sharing.test.ts`, `share-expiration-migration.test.ts` and recovery use real
non-owner roles for scope, concurrent revocation/moves/expiry, current account
status, token encryption, temporary-schema shadowing, independent quotas and
restore invalidation. The populated 011→012 upgrade retains capabilities and RLS.
Browser sharing/workspace/telemetry cases and `playwright.sharing-webkit.config.ts`
cover signed-out reads, owner review/retry, inherited scope, revoked reload/history,
generic metadata, denied third-party/auth traffic and 1440/390/320px accessibility.
No-JS active reading/navigation works; current Next unavailable/error fallbacks
are client-rendered, so verify 404 status/metadata/privacy headers independently.
