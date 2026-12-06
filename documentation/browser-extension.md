# Browser extension

Official listings are available on the
[Chrome Web Store](https://chromewebstore.google.com/detail/ghcndbpbnocjiefnbikdoakajemflcaa),
[Firefox Add-ons](https://addons.mozilla.org/firefox/addon/grove-private-notes/)
and [Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/epmjpecpdnjbgbjnjkfjafonocecffmo).
Each store approves versions independently; a public listing does not mean the
latest submitted update is live. Install and **Settings → Connections** link directly
to each store with **Add to Chrome / Firefox / Edge**, marking a recognized desktop
browser without hiding the other choices. Local packages for all three browsers
are under **Advanced: install a local package** on the
[install page](https://grovenote.app/install#browser-extension), with unsigned
downloads and source-build instructions kept separate from store installation. The
[design](design/browser-extension.md) retains the release requirements and deferred scope.

## Install and connect

Install only against a compatible deployed API, including migrations `037`–`039`
after `036` and the native OAuth-origin admission rule below. Default-origin CI packages
point at production; passing source CI does not deploy that server. An older API
rejects extension requests with **Origin is not allowed**, regardless of whether
the package is signed. Use a custom-origin build for an isolated local stack.

To build the unsigned packages, use Node 24 and pnpm 10.33, install the locked dependencies, then run
`pnpm build:extension`. The output under `packages/browser-extension/dist/` contains
`chrome/`, `firefox/`, `edge/`, a `grove-<browser>.zip` for each browser and
`packages.build.json` with each browser's manifest version, configuration, input inventory and hashes.
If the private extension manifest declares `browserVersions`, its `chrome`, `edge` and
`firefox` values identify the installable ZIPs. Otherwise all three inherit the product
version. The source release tag identifies the product in either case. Before changing
a browser version, check its last GitHub download and published, submitted and reserved
store versions; a public listing cannot rule out a pending submission.
The coordinated publisher rejects an independent map during preflight. Local
builds and CI can exercise it before a protected, reservation-aware download release.
Changing the website brand assets or root license also runs extension packaging
and browser checks because these files ship inside the ZIPs.
Successful source CI also retains these unsigned ZIPs and their report as a
`grove-browser-extensions-<source SHA>` artifact for 14 days.

The ZIPs also carry the pinned local spelling data, full notices and corresponding
source archives under `dictionaries/<asset revision>/`. See the
[data maintenance and replacement guide](../lib/shared/data/writing/README.md).
Builds verify the data and native binary hashes. These bundled assets do not
enable enhanced transmission or change the webapp's independent preference.
The worker rejects incompatible asset revisions, retains one active dictionary
and coalesces obsolete queued checks without retaining personal words in WASM.
Protected production delivery also attaches verified browser ZIPs and checksums
to the version's GitHub release, with direct **Downloads** links. CLI/plugins retain
their supported package-manager installation instead of separate raw tarball links.
Download availability alone is not server rollout or signing acceptance; see
[release downloads](release-conventions.md#release-downloads).

- **Chrome:** open `chrome://extensions`, enable Developer mode, choose **Load
  unpacked** and select the directory containing the extracted `manifest.json`.
- **Edge:** open `edge://extensions`, enable Developer mode, choose **Load unpacked**
  and select the extracted `edge/` directory.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, choose **Load Temporary
  Add-on** and select `firefox/manifest.json`. This development install ends when
  Firefox closes. Ordinary persistent Firefox installation requires Mozilla signing;
  renaming the unsigned ZIP to XPI does not bypass that requirement.

The manifests require Chrome/Edge 127+ and Firefox 142+, desktop only. These are
API/manifest floors, not claims that every version/OS is tested. Pin the toolbar
icon or use the suggested **Alt+Shift+G** shortcut (browser conflicts may require
rebinding). Chrome/Edge use a native side panel; Firefox uses its native sidebar.

Local spelling and grammar work without an account. To save and find notes,
choose **Sign in to Grove** or **Create an account**. The extension uses native
browser OAuth with PKCE; no key or website cookie is copied. After sign-in, a
new connection opens **Connect your browser** in the same browser window. Review
the prefilled name and switches. **All access** starts selected, including
deletion, Personal, current and future notebooks, AI writing and sharing links.
Choose **Read one notebook** for recall only, or switch off individual permissions.
Return to the panel after
approving. Use **Choose note access** to reopen a dismissed setup screen or
**Check access** if the panel hasn't updated. Existing approved connections skip
this step. If the website asks you to sign in, use the same Grove account.
Change or revoke access later in Connections.

### Listing and toolbar icons

Packages bundle Grove's dedicated **Listing & toolbar icons**, with approved source
hashes in [`assets/icons/source.json`](../packages/browser-extension/assets/icons/source.json).
Listing PNGs are supplied at 96, 128, 300 and 512px. Firefox selects the transparent
green/white toolbar Sprouts through native `theme_icons`; this follows the browser
theme, independently of the panel's Appearance setting. Chrome/Edge toolbar buttons
and the Firefox sidebar use the supplied green-backed mark as a contrast-safe
fallback, without extra theme permissions. SVG masters are retained in the packages.
These are bundled assets, not evidence of store publication.

## Use the panel

The signed-out panel starts with spelling and grammar. Choose **Writing settings**
to open those controls, or sign in if you want to save and search your notes.
The tabs stay in order: **Writing**, **Notes**, **Search**, then **Settings**. Writing
reviews the most recently focused eligible field on the active website, including
while signed out. Select a text field on the page if no review is available. The note editor
shows writing feedback and the character count together. **Notebook and source**
shows the save destination and page details.
Basic checks need no account. The panel does not present the anonymous grace
marker as expired product access. Search shows a count and last checked time;
a failed refresh labels retained results as earlier data, not a fresh result.

### Writing languages and regions

Spelling and basic grammar run locally by default in eligible prose fields across normal
website tabs, even while signed out, and they keep working after the anonymous
grace period ends (see below). Notes uses the same checker. Open an underline
or press **Alt+Enter** in the editor, then choose a correction or **Ignore**.
**Options** contains alternative fixes, **Add to dictionary** and secondary links;
the footer holds **Checking in this field**. **All issues** returns to the review
list without rechecking.
Choosing a correction copies it and replaces only that range with native Undo,
without changing an already-submitted save. Clipboard failure leaves the edit intact
and reports that copying was unavailable. Applying a correction updates only
the current draft, never an already-submitted save. Saving does not wait for checks.

Settings → **Writing checks** contains independent spelling/grammar switches, **More writing
options** for individual rules, automatic checking and highlights, and a personal
dictionary. Parent switches preserve individual choices. Writing switches and domain
exceptions apply browser-wide on this device, including after sign-out. Personal
dictionary words remain scoped to the API/account and language family (with a separate
signed-out dictionary). English regions share their original word key; the versioned
store keeps French and German lists separate within the same 1,000-word allowance.
Upgrade preserves existing opt-outs rather than resetting them.
They do not contain draft text or check results. Turning Grove off overrides them.

**Writing language** and **Region** offer English US/CA/GB/AU/NZ/ZA, French
FR/CA/BE/CH and German DE/AT/CH, restoring the last region per language. US/CA/GB/AU
use Harper for local spelling and basic grammar; the other nine choices use
bundled Hunspell spelling only. French regions share reviewed French spelling
data; Swiss German uses Swiss orthography. The controls do not translate the
interface or detect language from drafts. The regional preference
store verifies an old-format pause record before activating a non-US choice.
An incompatible older writer leaves checks paused until a region is selected
again; unknown saved locales never silently become US English. Completed word
migrations and empty lists take precedence over retained legacy words. Result
checks include both generations and the bounded active word list, including
interrupted saves and deleted dictionary bundles. The trusted background supplies
the canonical enhanced locale and rejects page overrides; the API filters only
that region's reviewed rules. French/German AI tools stay unavailable
without erasing their saved choices.

The extension bundles the engines, regional dictionaries, source archives and
notices. WASM and dictionary hashes are checked before use. Local spelling works
signed in, signed out and offline without third-party downloads. Adding a personal
word suppresses only spelling findings in that language, not nearby grammar.
Spelling-only checks do not claim grammar passed, and turning spelling off where
local grammar is unavailable does not report an empty successful local pass.
Optional enhanced checks and AI sentence tools remain separate workflows.

A small bundled product-name list recognizes approved spellings such as Excalidraw,
Canva and ClickUp without using personal-dictionary space. It does not suppress
nearby grammar errors or automatically correct brand names. Local and enhanced
checks use the same list.

### Enhanced spelling and grammar

Signed-in writers can allow **Settings → Enhanced checks** when the private checker
is available. Choose **Notes in this extension** or **Current website only**; review
the exact website shown before allowing it. Each account, connection and exact
HTTP(S) origin has a separate grant. This does not enroll the webapp or other sites.
Both enhanced checking and **Also check as I type** start off. Manual checking uses
**Check writing** in the review footer or Notes toolbar. Automatic enhanced checks
also respect the existing browser, field, domain, spelling, grammar and typing switches.

Only the paragraph at the cursor (at most 1,500 UTF-16 units, within the existing
6,000-character review window) is sent through the
trusted background and authenticated Grove API to its private LanguageTool service.
Code, URLs and link destinations are masked; masking is not anonymization. The
paragraph's other words are still sent. Oversized paragraphs are skipped rather
than silently sending the full field. Dictionary entries are never uploaded.
Local results appear first; busy, offline or failed enhanced checks leave them
usable. Corrections retain the existing safe-apply, excluded-field and Undo rules.

Consent changes abort in-flight client requests; edits, pauses, account changes and
permission removal discard stale results. Turning checks off cannot recall bytes
already transmitted. Text and corrections are not persisted in browser storage,
SQL, background work, analytics or provider logs. The server stores only consent
metadata, connection ID and a hash of the exact site, with a maximum of 200 scopes
per connection. An uncertain settings write disables the device's enhanced scope
until **Refresh enhanced checks** reconciles it. Server connection authorization,
current consent generation and OAuth validity are rechecked before results return.

Rollout requires forward migration `053` before the new API, followed by updated
extension packages. Old extensions remain local-only. Store approval of a new
package is separate from backend activation. Verify authenticated opt-in, manual
and automatic checks, cancellation, opt-out, excluded fields, local fallback,
apply/Undo and exact-site isolation against the deployed checker; packaged HTTP
fixtures do not prove hosted acceptance.

Local checking needs no per-site setup. Writing checks → **Check writing everywhere** pauses local
assistance browser-wide; **Skipped websites** skips a chosen hostname and all its
subdomains, across HTTP(S) and ports. Domain matching uses label boundaries, not
substring matching: blocking `example.com` also blocks `docs.example.com`, but not
`notexample.com` or `example.com.other.test`. A child exception cannot override a
blocked parent. **Use current domain** fills the exact hostname for review; it does
not guess a registrable parent. Remove an exception to inherit browser defaults.

The extension releases a focused editor when a page enables Grove’s native
proofing. When native proofing stops, the extension can resume on the same
focused editor if it is still eligible; there is no need to refocus it.

Eligible textareas include one-row/autogrowing composers. Ordinary text inputs need
an identifiable prose purpose, such as Message, Subject, Article title, Comment or
Description. Visible DOM `contenteditable` roots can be checked, including focused
editors in open shadow roots. An ARIA textbox role alone does not make a widget
editable. Text projection and replacement are bounded; partial rich-text checks offer
copying rather than a claimed safe whole-document edit. Native Undo is retained for
supported replacements; review the text if an editor rejects a correction.

Passwords, usernames, identity/contact/address/payment/code fields, search/filter
controls, non-text and numeric-inputmode fields, readonly/hidden controls and author
opt-outs are excluded before reading content, even when presented as textareas or
rich editors. Article titles differ from identity/job-title fields. Label inspection
is bounded, follows static accessible labels and skips nested editors; ambiguous
text inputs or excessive metadata stay unbound. Closed shadow roots, child frames,
canvas/document-model editors such as Google Docs and browser-internal/private pages
remain unsupported. Generic DOM coverage is not a compatibility claim for every
version of Lexical, Slate, Quill, CKEditor or ProseMirror. Domain restrictions cannot
override a globally disabled feature. Browser-withheld site access, restricted pages
and private browsing remain unavailable; extension controls cannot bypass native grants.

Checks cover a bounded 6,000 UTF-16-unit window and expose partial coverage for longer
text; results never replace newer typing. Keystrokes coalesce and proofing runs off the editor thread. The editor applies results only to the draft version that produced them.
Warm latency is a regression measurement, not a universal responsiveness guarantee.
Run `pnpm test:writing` and the installed browser journeys to reproduce the focused
rules, bounds, source/Undo, permission and excluded-field checks.

### The margin mark and review

A small soft-filled button shows the current field's issue count **inside** its right
edge (bottom-right for multiline editors). The button is inset from the scrollbar
and resize handle. It occupies only clear space, never an exterior gutter or typed
text/the caret. When the field is too small, full or obscured to prove that space
is free, the mark hides; use **Alt+Enter** or Writing in the sidebar. A paused field
also hides the mark when its last verified placement is no longer current; opening
the review retains the On control without reading paused text for positioning.
Grove never resizes or pads the host editor to fit its UI.

The indicator stays compact, with a category icon and count rather than a label.
Its hit area never expands across text on hover or focus.
The native hover tooltip and accessible name supply the full status; click or press
Enter to review. The most common remaining error type sets the icon and colour:
red spelling or amber grammar; spelling wins ties. A green check means no findings
from a current complete check of enabled categories, not a correctness guarantee.
A grey pause means checking is off. Unchecked, checking, failed and partial-zero
states stay neutral. Partial findings use their dominant colour and retain **+**.
Stale counts clear when text changes. **99+** is a display cap; opening
the overview shows the known count. A **+** on a partial count is not a whole-field
total. Coverage and disabled categories are explained in the review.

Click the count to open the issue list, with category filters above and the field
On/Off control below. Selecting a correction switches to a compact context menu:
one affected passage, the primary fix, **Ignore**, **All issues** and a single
**Options** disclosure. Counts, filters and other issues stay out of that view.
Double-clicking a flagged word opens that correction, including a word within
a longer issue. Two short grammar repairs can appear together; reviewed rules
explain the edit. Click elsewhere in the field to continue writing there.
Spelling omits the generic “possible spelling
mistake” text. Options holds alternatives, dictionary and sidebar/settings links
without nested submenus. Partial-check and disabled-category warnings remain visible.
All issues restores the prior category filter and scroll position, including when
the selected category has no issues left; unaffected rows stay mounted.
Copy-only corrections name that action and leave the text and issue count unchanged.
An empty copy-only replacement instead explains what to remove manually.
Escape closes the topmost disclosure or review and
returns focus without scrolling the editor. The dropdown is an ordinary nonmodal
review surface, not a replacement for browser right-click/paste/Undo menus.
Opening this review or resuming a paused field runs only permitted local checks.
It does not start a manual enhanced request; use **Check writing** for that under
the current scoped consent. Independently allowed typing checks keep their policy.
The card stays beside the selected text and scrolls internally when needed. It
closes if its source leaves view or no safe placement remains; keyboard and sidebar
review routes remain available without resizing the host editor.

**Checking in this field** pauses just that DOM editor on this page, including
blur/refocus. It retains an On control but clears pending results and checked text.
Reload ends the field pause. Global Grove Off, browser-wide writing settings,
domain exceptions, author opt-outs and browser grants still win; this control cannot
override them. Other fields and Notes remain independent.

**More** in the overview or **Options** in a correction includes **Open in sidebar**,
which explicitly opens Writing; **Writing settings** opens
Settings. If the native browser declines to open its panel, the in-page review
remains usable. The sidebar shares the same current-field issues and actions;
changing the active tab or field fences old corrections. Only bounded issue context
passes through trusted extension messages in memory. Review context is not stored
as a note, logged or persisted in browser storage. Local checks do not transmit
text; optional enhanced checks send the eligible paragraph under their separate grant. Local checks remain
available offline and signed out. See the [extension gallery](design/screenshots/browser-extension/README.md)
for scoped screenshots and qualification limits.

### Explicit AI writing tools

The expanded local field adapters do not expand AI access. AI selection tools
retain their existing multiline-textarea eligibility, connection grant and consent;
prose inputs and DOM rich-text adapters do not gain AI selection tools. Enhanced
paragraph checking uses its own explicit grant described above.

Select one sentence, then choose **Use AI** (or **Alt+Enter** with a selection).
The compact menu offers **Shorten**, **Expand**, **Rewrite**
and **Humanize**. Only the chosen tool runs. Selection and opening the menu send
nothing. Select a single word instead to see **Synonyms**, **Opposite words**, **Rewrite**
and **Humanize**. Word alternatives are requested from the configured AI provider,
not an offline thesaurus. Opposites deliberately change meaning; review before choosing.
First use shows the selection and configured provider disclosure with
**Generate alternatives**; valid connection-scoped consent is reused across editors
and tools. Changing the provider profile or disclosure requires new consent.
In an eligible English textarea, double-clicking a whole, unflagged word also opens
the word menu. It runs no tool until you choose one; plain selection and native
copy remain available.

Explicit rewrites also send bounded context from that same eligible editor:
the previous/next sentence, surrounding fragments of the containing sentence, and
whether the selection starts/ends its sentence or paragraph. Each excerpt is capped
at 500 UTF-16 units, from a window of at most 6,000 units around the selection. No
other field, page body, URL or notebook is read for this context. First-use consent
briefly explains that AI uses the selection and nearby text; the result card shows
alternatives, not request excerpts or position flags. Selection/menu opening sends
nothing. Synonyms and opposites
still send only the selected word. Policy `rewrite-context-v3` requires fresh consent
instead of silently reusing selection-only approval. The UI and trusted client both
reject cached selection-only consent before context can leave the browser. Only the selection is replaced;
surrounding sentences/paragraphs are reference, not output.

Grove requests three distinct alternatives and accepts two or three after validation.
The editor remains unchanged until a choice is made. Each alternative has separate
**Replace** and **Copy** actions; **Original** discloses the selected wording for
comparison. Choose Replace to change only the
current selection and copy it in the same click, with native Undo. **Copy** alone
does not edit; **Close** dismisses the card. Clipboard failure never rolls back a
successful replacement or reports copy success. Editing, disabling AI
or losing eligibility closes stale results. Humanize means natural conversational
wording, not an AI-detection guarantee. Output can be wrong: structural validation
does not establish factual or semantic equivalence. English is the supported contract;
sentence segmentation is not language detection or an automatic translation feature.

Feedback sits below the alternatives, without an empty status block before them.
Returning to a tab rechecks expiry; expired alternatives are removed, while
unexpired results keep their original deadline. Scrolling the selected passage out
of its textarea closes its anchored results without requesting replacements.
When a correction has no applicable replacement, selecting it focuses **Ignore**
instead of leaving focus on the issue label.

In extension Settings, **AI writing → Show AI tools in this browser** is
independent of spelling and grammar under **Writing checks**.
Site restrictions and Grove Off still win. Enabling a switch never generates text.
AI needs a separately approved **Allow AI writing tools** permission in
the setup screen or Grove Connections; note access alone is insufficient. The
extension’s **Manage AI permission** link opens this browser’s connection.
Missing configuration, permission
or network does not disable local checks, which never fall back to AI.
Website AI additionally requires browser-supplied document identity; hosts without
it keep AI unavailable rather than reuse another document's authority.

### Writing limits

Spelling and grammar checks run on your device and are unlimited on every plan,
including signed out. Each explicit AI rewrite request uses one rewrite from
your monthly allowance: **100 a month on Free** (up to 30 a day) and
**1,000 a month on Pro** (up to 200 a day). One request returns up to three
alternatives and counts once; reopening the same completed result is free.
When the allowance runs out the card shows the returned reset date/time without
guessing whether the daily or monthly limit was reached — local
checks, Copy and your draft keep working. Allowances reset on the first of
each UTC month and do not roll over. See the
[billing guide](billing.md) for the full allowance table.
The tool menu does not repeat both plan allowances before every request. The
limit state uses the returned rewrite allowance/reset information; configured
provider disclosures and consent renewal remain unchanged.

Requests persist before HTTP **202** acceptance; Grove's existing enrichment workers
perform generation. The UI reads durable queued, processing, backoff, expired-lease
recovery, uncertain, failed and completed states. Polling only reads status; it does
not execute work. Unknown acceptance offers status reconciliation, not automatic
regeneration. Cancellation fences Grove output; it cannot recall a provider call
already sent. If cancellation cannot be confirmed, server staging still expires.

- **Notes:** write a Markdown note. The current tab's URL, title and capture time
  fill locally when the panel opens, and follow navigation until the note is edited.
  Typing, changing the destination or starting a save
  pins that note's page. Navigating or reopening the panel never replaces it.
  **New note** resumes following the current tab. Choose the notebook under
  **Details**. Source metadata is automatic, with no source-link fields or controls.
  Authored text stays unchanged; external selections remain quoted. Context-menu
  **Save selection**, **Save link** and **Save
  page link** prepare a session inbox; reviewing a capture never saves it. Replacing
  a nonempty draft requires confirmation. At most five inbox captures wait per window.
- **Search:** one bar searches active notes across every scope approved for this
  connection. No notebook, page selector or submit button is needed. Input waits
  250ms before searching, IME composition waits until committed, and clearing the
  bar clears results without a request. Enter retries immediately. Old responses
  cannot replace newer results, including after pause or sign-out. **Show more**
  uses the server cursor for the same query; unchanged rows stay mounted. Failures
  retain previous results, label them stale and offer **Retry search**. Results
  show bounded, noninteractive Markdown previews, omitting raw HTML. Each has a
  visible **Open** action and one **Note actions** menu with **Copy** and **Share**;
  there are no selection checkboxes or
  bulk actions. Arrow keys, Escape and outside clicks work without moving the list.
- **Read and copy:** opening a result rechecks access and renders its Markdown/GFM
  document: headings, lists, checklists, tables, quotes, code and safe links.
  **Copy note** rechecks its version before copying the original Markdown;
  **Open in Grove** opens the full editor. HTML remains literal text, unsafe links
  are inert and images/media never load automatically. PDF/Word originals are not
  fetched or extracted in the extension; previously imported Markdown is readable.
- **Share:** choose **Share** from a result's menu or reader. In Notes, open
  **More note actions** and choose **Share** or **Save & share**. **Save now**
  remains separate.
  A new note saves first; changed/uncertain drafts cannot publish an older snapshot.
  The compact dialog identifies the note without reopening a full reader. Its
  title expands a saved-note preview; **Link options** holds expiry (initially one
  week), the URL and **Turn off link**. **Create link** explicitly publishes; the
  single main action then becomes **Copy link**, which rechecks current sharing
  access. Clipboard failure expands the options and selects the real URL for
  manual copying. Escape returns to the invoking note action. Unknown outcomes
  offer **Check sharing**, not an
  automatic second publication. Sharing needs its own owner-approved **Allow sharing
  links for accessible notes** permission in Grove Connections; note access alone
  is insufficient. See [sharing](sharing.md#extension-note-links).
- **Settings**, last in navigation, provides appearance, writing options, account
  access and a short privacy summary. IDs, backend addresses, storage/worker details
  and raw provider/validation errors are not shown. Unconfirmed saves show recovery actions; a
  confirmed receipt removes the corresponding pending item. Access management,
  notebook discovery, refresh and sign-out remain available. The last chosen
  destination is remembered per API/account; existing drafts take precedence.
  System/light/dark appearance saves automatically on this device. Enablement has
  one home in the persistent header. Search has one result list and copy action.

### Anonymous grace and trial

The extension works without an account. Local spelling and basic grammar checks
run signed out from install and keep working after the grace period ends; they
never require sign-in, contact Grove, or consume any quota.

Saving, search, capture, reader sharing, and AI writing tools need an account.
For the first **14 days** after install the signed-out panel invites you to try
these with a free account; after day 14 it asks you to create a free account to
continue them. The install date is stored on the device (`chrome.storage.local`,
with a `chrome.storage.sync` backup when browser sync is on). Reinstalling keeps
the original date while sync backup exists; with sync off a reinstall restarts
the local-only grace. This is best-effort and documented: the grace only times
the signup nudge, never Pro access. Once you create an account, Settings →
Billing offers a single-use **7-day Pro trial** with full Pro allowances (card
required; converts to paid unless cancelled). Each account gets one trial; an
administrator can restore eligibility. See [billing](billing.md#subscriptions).

Notes opens directly to the editor. The first save is explicit (**Save now**);
after it, changed text, notebook or source saves itself after a short editing
pause as a guarded update of the same note, never a second capture. Each timer
save names the prior receipt. If the draft expires or is replaced before the
background handles it, that timer cannot create a note or replay another save.
Autosave
waits out IME composition and never runs while Grove is off, access is
unapproved, an earlier save is unresolved, or the connection lacks write
access; a rejected conflict stops autosave, keeps the local draft and links
the contested note for review instead of silently rebasing. Save outcome and
newer unsaved edits remain visible without version/indexing diagnostics.
There are no source-link fields. Mounted approved panels follow source metadata
locally until the first edit pins it; only a save transmits it. Context-menu
captures keep their original event source, including the first click that wakes
the extension. The panel opens during the gesture; the persisted On/Off setting
is checked before anything is added to its local inbox. Unknown/failed-save
retries retain the exact original provenance snapshot even after a tab change.
Restricted/private pages produce no automatic source. Required consent and uncertain-
save safeguards remain; automatic provenance is not automatic note capture.

### Turn Grove on or off

The single header switch is always available, including in Settings and while off.
There is no second enable/resume control to keep in sync. Turning Grove
off persists on this device across panel reloads and browser restarts, removes its
context-menu entries and adds an **OFF** toolbar badge. The toolbar/shortcut still
opens the native panel so Grove can be turned on again. Off blocks extension API
requests, sign-in/refresh, captures, search, reads, source attachment and sharing
in the trusted background, not only through disabled buttons. Opening an off panel
does not authenticate or contact Grove. Appearance and Settings remain available.

Switching off waits for earlier serialized actions to settle; a save already sent
is not cancelled, deleted or falsely labelled unsuccessful. Autosave of changed
drafts does not run while Grove is off. Session drafts/tokens,
capture inboxes and opaque recovery receipts retain their normal scope/expiry rules.
No unknown save is automatically retried on resume. Changing appearance cannot
enable Grove. Other mounted panels update immediately and close private review
dialogs while off; the current draft is not replaced. Turning on rechecks access.
This is a device pause, not grant revocation or the browser's add-on uninstall switch;
use Connections to revoke access and Sign out to clear a mounted session.

The panel uses a persistent header/navigation frame with a separately scrolling
content area: controls cannot scroll beneath navigation, and view changes restore
their previous scroll position. Writing, Notes, Search, then Settings stay in that order;
the active destination marks itself current for assistive technology. Notes and
Search disable while Grove is off or unapproved while Settings stays available.
Switches and navigation buttons work with the keyboard and retain focus.
Search preserves its input/results when switching views. Unchanged rows remain
mounted during refresh. Per-note actions recheck access and saved versions; a
focused action menu returns focus to its trigger, and sharing never publishes
just because its dialog opened.

Internal/file pages cannot be attached; private browsing is disabled. An untouched
draft clears its automatic source when a readable web URL is unavailable; edited
drafts retain their pinned source. The owner-approved `tabs` permission reads
active-tab URL/title across sites and may show a browsing-history warning on install
or update. It does not grant document contents or history API access. Only mounted,
enabled, approved panels follow their own window's active tab; no navigation listener
collects browsing data in the background. Source values stay in scoped session
storage and reach Grove only on a save, never from navigation or search.

## Implemented contracts

### Reviewed capture values

`@lib/shared/web-capture` provides `normalizeWebUrl`, `webCaptureSchema` and
`formatWebCapture`. The strict provenance value contains only `url`, `title` and
`capturedAt`; a web page is a cited external source, not a verified Grove fact.

URLs accept HTTP(S), reject embedded credentials, controls/whitespace and inputs
over 4,096 characters, normalize the standard URL authority and remove only the
explicit tracking-parameter set in the source. Functional query bytes/order,
duplicate keys, unknown parameters and all fragments remain intact. No link,
canonical hint, image or page is fetched. Titles are single-line, at most 300
characters; capture timestamps are UTC ISO datetimes.

Formatting escapes quoted external text and attribution as Markdown, while manual
notes retain their authored Markdown unchanged, with automatic provenance stored
separately rather than appended to the body.
Drafts distinguish authored text from context-menu excerpts; existing legacy source
drafts keep their original quoted formatting and unresolved saves keep exact bytes.
Link-only captures are supported. The shared
250,000-character note limit includes attribution for quoted external captures; overflow is
rejected, never truncated or split. A valid source can still contain sensitive query
parameters. Its hostname is visible under Details before an explicit Save; following
a tab never sends its metadata to Grove or fetches the page body.

These helpers do not widen the general `remember` schema. Browser-specific endpoints
are `POST /v1/browser/connect`, `POST /v1/browser/captures`,
`GET /v1/browser/captures/:operationId` and `POST /v1/browser/pages`. They use the
normal authentication, quota and connection-grant boundaries. Capture accepts an
operation UUID, content, destination, `capture: explicit` and optional provenance.
With a note ID it also requires that note's expected version and optionally an
edit-session UUID: the update locks the target row, reuses the normal version
fence and edit coalescing, and rebinds provenance to the new revision; stale
versions, cross-account targets and a changed source without a new revision are
rejected conflicts, never silent rebases. Replaying an operation whose note has
moved past its receipt reports the conflict instead of presenting stale content.
The note, structured revision, provenance, replay receipt and normal durable
processing jobs commit atomically. Acceptance of a note is not completed indexing.

Private API requests accept exact native `chrome-extension://<32-letter ID>` and
UUID-shaped `moz-extension://<ID>` origins only after OAuth verification. A native
origin is not identity proof: sessions and API keys cannot use this exception,
unapproved grants cannot read/save, and revocation still denies access. Website
origin restrictions and website CORS remain unchanged. The regression exercises
both native schemes, malformed/foreign origins, sessions, keys and revoked grants
against the real authentication and disposable PostgreSQL services.

Migration `20261105_037_browser_capture` follows structured documents `036`. Its
tenant-isolated `web_captures` table retains source history without changing note
row shapes. A database trigger invalidates active associations when content changes,
including structured edits. Metadata-only changes preserve associations; archive,
expiry, deletion and scope loss exclude matches. Cursor signatures bind URL,
account, connection and grant. Exports include active provenance; queued imports
validate it and use the existing scoped/idempotent worker. Retained authored data
is not physically erased by content edits or soft deletion.

### Writing work and temporary data

`@lib/shared/writing-assistance` owns tool identities, word/sentence selection and
strict request/output bounds: 2,000 UTF-16 units per sentence, up to three alternatives
of at most 4,000 units each. Requests contain an operation UUID, editor-session UUID,
`language: en`, explicit tool and selected text in the `sentence` field. Optional
rewrite `context` contains only four bounded excerpts plus sentence/paragraph
start/end flags, never separate browser metadata or retrieved notes. Excerpts may
contain anything the user typed, including a URL or private detail. First-use
approval explicitly covers nearby text. Context shares encrypted staging, exact replay
identity and expiry with the selection; opaque queue payloads remain unchanged.
Synonyms/opposites require one word of at most 80 units and reject context;
their returned alternatives are also limited to 80 units. Other tools use one sentence.
Except for requested opposite words, the provider is asked to preserve meaning,
names, numbers, negation and uncertainty, and to treat the selection as data rather
than instructions. Opposites deliberately reverse the word's meaning. Grove retrieves
no external context or tools for a rewrite. The provider is told to use supplied
editor excerpts only to fit the selection, never repeat or rewrite them. This is
not a semantic-safety guarantee.

The authenticated browser API adds:

- `POST /v1/browser/writing/consent`: accept/revoke the current disclosure policy.
- `POST /v1/browser/writing/requests`: commit encrypted staging and durable work;
  return **202**, not provider completion.
- `GET /v1/browser/writing/requests/:id`: read scoped current state/alternatives.
- `POST /v1/browser/writing/requests/:id/cancel`: retain an opaque cancellation receipt
  even before acceptance, preventing a delayed POST from recreating cancelled work.

Migration `20261106_038_writing_tools` follows `037`. Forced-RLS consent, request and
cancellation tables are scoped to the account/connection. `writing_enabled` defaults
false on connections, independently of note permissions. Grant/lifecycle changes
invalidate consent, erase temporary text and fence late writes. Workers recheck the
profile, disclosure, consent version, processing epoch, account/connection and lease
before provider dispatch and publication. Exact replay does not regenerate output;
provider-started attempts become uncertain after interruption/reclaim, never automatic
provider retries. Writing tasks and memory jobs share enrichment admission across replicas.

Selected text/results use AES-256-GCM with tenant/work-bound authenticated data.
Input is cleared after completion; results and unfinished input expire 15 minutes
after acceptance. Reads enforce expiry immediately; existing retention workers clear
expired ciphertext in bounded batches even without another user request. Cleanup may
lag the deadline while workers are unavailable. Cancellation/failure clears scratch;
opaque work/replay/cancellation metadata and usage accounting remain. These are not
notes, revisions, exports or a saved rewrite history. Provider retention is separate
and must be accurately disclosed; cancelling cannot erase already-transmitted content.

API and worker need the same dedicated `WRITING_STAGING_KEY` (32-byte hex, not another
service key), an accurate `WRITING_PROVIDER_NOTICE` (20–1,000 characters), and the
existing generation provider. Both optional writing variables must be set together;
leave both unset for local-only checking. The extension never receives this key or
provider credentials. Key rotation makes previous scratch unreadable; do not present
configuration alone as live-provider acceptance. Use the normal deployment process;
this guide authorizes no production configuration or migration execution.

### Draft and save snapshots

`createCaptureDraft`, `readCaptureDraft` and `editCaptureDraft` are the shared draft
contracts. Reads require the exact HTTPS API origin, account and connection,
and reject malformed data, future updates and expired drafts. Drafts have a fixed
24-hour maximum from creation; edits cannot extend it. Runtime drafts, capture
inboxes, OAuth tokens/state/verifiers live only in trusted browser **session**
storage. Closing a window removes its drafts/inbox; sign-out clears all session
data and mounted private views across open panels. A browser restart requires
sign-in again. Session storage is not an OS vault, and no offline library is kept.

Draft source ownership is persisted as automatic or pinned. The first local edit
fences late metadata before storage responds. Manual removal stays removed even if
the editor is emptied. Legacy drafts are protected; only truly pristine legacy
drafts can start following automatically. Repeated identical URL/title observations
do not change capture time, extend expiry or churn storage. Inbox captures remain
pinned to their original event snapshot rather than a later tab destination.

`prepareCaptureSave` creates an independent local command snapshot with an
operation UUID, formatted content, notebook and optional provenance. After a
saved receipt, later snapshots carry that note's ID, its expected version and
the draft's edit-session UUID, so subsequent saves update the same note behind
the server's version fence instead of capturing again. Runtime saves
persist this snapshot before authorized HTTP I/O. While a save is unresolved, only
the same UUID and exact snapshot can be
retried; newer edits/destinations stay in the draft without altering the snapshot.

`settleCaptureSave` accepts failed/uncertain outcomes or a matching saved receipt
with note ID, version and indexing status. A completed operation cannot be replaced
by a stale failure; a later save requires a fresh UUID. Receipt validation is only
local structural validation, not proof of server storage, access or indexing.
Runtime receipts come from authenticated responses. Network/ambiguous failures show
**Save not confirmed**, not success; retry replays the original request without losing
newer edits. Settings can reconcile a scoped opaque receipt after session loss.
A definitive rejection keeps its retry snapshot in the draft, but does not
leave an unconfirmed receipt in Settings. If an earlier attempt was ambiguous,
its recovery receipt stays available even when a later retry is rejected.
Local persistent storage contains only device enablement/appearance preferences,
public OAuth registration, destination IDs
and at most ten opaque recovery receipts, pruned after seven days; never note bodies,
page/draft URLs, access tokens, refresh tokens or PKCE verifiers. Writing preferences
also retain explicit domain exceptions and personal dictionary words; AI work
ownership stores only opaque IDs in trusted session storage. A missing receipt is not proof
that an uncertain provider operation never happened; do not blindly create a new save.

### Native browser adapters

`browserProfile` distinguishes Chrome/Edge `sidePanel` + service-worker targets
from Firefox `sidebarAction` + event-page targets. The build generates their separate
MV3 manifests from the same source with the browser versions described above.

`openNativePanel` directly calls the supplied native API in the original user event,
before any await, preserving method receiver and user-gesture timing. Missing APIs
and rejected native calls remain errors, with no fabricated success/fallback.

`contextMenuCapture` handles only the two explicit Grove selection/link menu IDs.
It rejects private/unknown-private browsing state and oversized/empty selections.
Selection provenance uses the event frame/page URL rather than a later tab URL.
It does not attribute a parent page title to a frame, a changed tab title to an old
page, or the containing page title to a link target. It performs no browser reads,
storage writes, page traversal, messages or remote I/O. Runtime menus place its
snapshot in the review inbox. Panel RPC accepts only this extension's exact panel
URL/ID, validates bounded requests and fences account/connection changes. Website
writing has a separate, bounded content-script protocol restricted to the verified
extension ID, ordinary top-level non-private tab, native origin access and effective
browser/domain settings. Content scripts cannot invoke panel capture/search/auth commands or receive
tokens. No external-message listener, analytics, history, cookie or clipboard-read
permission is included. Approved `tabs` metadata access supports mounted-panel source
following. Bundled content scripts run on ordinary HTTP(S) tabs
by default, guarded before field reads. Broad HTTP(S) host access is declared for
local writing and may require native installation/update approval; users can withhold
it in the browser. Network CSP still permits only the exact configured API/issuer;
writing text is never sent by local checks. `scripting` attaches to already-open tabs
on installation and removes legacy optional-site registrations.

## Build and verification

Cloud builds use `https://grovenote.app` for the website,
`https://api.grovenote.app` for the API and `https://clerk.grovenote.app` for OAuth.
Artifact checks inspect each Chrome/Edge/Firefox ZIP's homepage, permissions and
compiled background configuration. Keep Firefox's existing `grove@usegrove.cloud`
add-on ID: it is a stable installation identity, not a network endpoint. A merged
default change does not update already-issued ZIPs or store installations; those
still require the coordinated release and the browser/store's normal update flow.

```sh
pnpm build:extension
pnpm test:extension
pnpm test:extension:service # disposable real API/worker PostgreSQL roles
pnpm test:writing
pnpm test:writing:service # also needs disposable migration URL; TEST_AMQP_URL enables broker checks
pnpm --filter website exec playwright install chromium
pnpm test:extension:browser
pnpm build
pnpm test:artifacts
```

`build:extension` uses esbuild's browser target, not a native CLI bundle. In addition
to the packages, it keeps the isolated ESM `core.js` and `core.build.json`. Runtime
scripts, WASM, fonts, logo, icons and their licenses are local. CSP permits the bundled
worker and WebAssembly compilation, but forbids remote/inline scripts, JavaScript
`eval`, frames and objects. No proofing resources are web-accessible. Chrome and Edge
use a private offscreen document to host the dedicated worker; Firefox uses its
background page. Before sending draft text, Chromium probes that exact private
document with a draft-free protocol/asset handshake and replaces an incompatible
host. Replies must match the selected locale and language; raw legacy replies
are rejected. Network access outside the package is limited to the exact
API and issuer hosts. Self-hosted builds may set `--apiOrigin`, `--siteOrigin` and
`--issuer` to exact HTTPS origins; rebuild manifests/CSP and qualify OAuth separately.
No runtime arbitrary-host setting or wildcard redirect is offered.

Firefox host match patterns do not support ports. A custom-port Firefox build
therefore requests only the configured HTTPS hostnames, deduplicated across API and
issuer; exact ports remain enforced by `connect-src` and OAuth endpoint validation.
Chrome/Edge retain the configured port in their API/issuer permission patterns.
Local writing also declares broad HTTP(S) access in every target, without widening
network CSP. Custom-origin acceptance must use the actual
Firefox network stack, not seeded tokens or intercepted fetch responses.

Root lint/types/build, ordinary TypeScript tests and artifact tests cover the new
core. Fast `test:extension` runs capture, drafts, platform, oauth, client plus
messages, webextension guards, reader summaries/rendering, share-URL validation
and clipboard helpers. Artifact checks rebuild in isolated directories, compare deterministic bytes,
restrict the input graph to reviewed core/shared/Zod code, require no external
imports and exercise exports in a sandbox without Node globals, DOM or fetch.
Runtime/package checks also validate deterministic ZIPs/manifests/CSP, trusted
messages, off-state request/menu enforcement and storage feedback. Installed Chromium journeys exercise the real
package with synthetic HTTP/auth, native panel calls, retry, reading/copying,
sharing, cross-panel sign-out, unknown-save pause/reopen/resume, theme isolation,
keyboard-switch focus and 320/390/768px accessibility/overflow (including short
windows and dark Settings). The host test starts with a signed-out, offline spelling
and grammar check. The installed margin fixture additionally exercises prose inputs,
DOM rich-text formatting/Undo, CSS-hidden projection barriers, open shadow roots,
field pause, category filtering and scoped sidebar actions.
Writing-card regressions also check local-only opening/resume, retained category
filters and list focus, copy-only corrections/deletions, explicit rewrite consent
and status reconciliation without generating again. Selected source must remain
visible; offscreen anchored cards close without changing the draft.
Default CI runs the
complete shared journey once with the Chrome package, plus short installed-worker,
manifest/permission, native side-panel and capture-message smoke checks for both Chrome and
Edge packages. All-target artifact and native Firefox checks remain distinct.
Both installed packages use Playwright Chromium by default; this is package
qualification, not evidence from branded browsers. Use
`EXTENSION_FULL_TARGETS=1 pnpm test:extension:browser` to replay the complete shared
journey for both packages. To test branded
desktop browsers in isolated profiles, set `EXTENSION_CHROME_BINARY` to a Chrome
executable with CDP `Extensions.loadUnpacked` support and `EXTENSION_EDGE_BINARY`
to an Edge executable. Either branded-binary override also enables the full
two-target journey. The short package smokes still use Playwright Chromium; the
branded Edge journey checks side-panel API acceptance, not visibility.

`MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1 python scripts/testing/browser-extension-firefox.py`
uses an isolated native Firefox profile and temporary add-on to check signed-out
spelling and grammar on a loopback page in offline mode, native sidebar, capture,
formatted search and reader/copy with synthetic HTTP/auth. This variable
permits test automation of that disposable browser only, not application privilege.
Firefox packaging can also be checked with `pnpm dlx web-ext@10.8.0 lint --source-dir
packages/browser-extension/dist/firefox`. [Visual evidence](design/screenshots/browser-extension/README.md)
states the exact host/source and remaining limits.

## Rollout and acceptance boundaries

Apply migrations `037`–`039` as explicit forward-only owner operations after `036`,
deploy the compatible API/worker, then distribute a matching extension. Source CI
does not do this rollout. Configure optional AI staging/disclosure only after reviewing
the actual generation provider and retention. Pending connections cannot write with
AI or share. The owner approves those switches in the connection form; writing
still requires consent, and creating a link requires a separate action. Local checking
needs neither provider nor writing secrets.
Existing stores/provider registration and production
schema are not modified by build or tests. Store identities/signing, real native
OAuth consent/redirect/refresh, authenticated cross-origin production requests, supported
OS/browser-version matrices, suspension/restart recovery and actual first-use timing
still need release acceptance. Writing also needs live-model meaning/quality review
and native writing/permission-removal qualification; synthetic alternatives do not
establish these. In particular, a Chromium fixture is not branded
Chrome acceptance, and Edge method acceptance is not visible-sidebar qualification.
Verify each public store listing before linking it; unsigned builds do not prove
store availability or an under-one-minute setup.

### Offline store/reviewer handoff

The package and listing name is **Grove: Grammar Checker & Study Notes**.

Short description: “Check grammar and spelling as you write. Save and find study
notes in your browser.”

Lead with **Catch the typo. Keep the thought.** Grove checks English spelling and
grammar on your device without an account. Choose a fix rather than having edits
made for you. Sign in to save class notes and reading takeaways, keep the page
they came from, and find them again in your notebooks. Optional AI rewrites need
separate writing permission and run only when you request them and consent to
sending the selected text and nearby context.

Use the marketing kit’s Grove Sprout and proofreading artwork for the listing.
Use screenshots of the version being submitted, led by a spelling or grammar
correction and followed by saving and finding study notes. Do not reuse older UI
captures as current screenshots or imply flashcards, quizzes, full-page import,
offline search, Safari/mobile or store availability before approval.
The product homepage is `https://grovenote.app`; legal/privacy declarations and
store-owned support fields need operator review before submission.

| Permission             | Purpose                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `identity`             | Native public-client OAuth sign-in                                                       |
| `storage`              | Trusted session drafts/tokens; bounded public/opaque local state                         |
| `activeTab`            | User-invoked current-page URL/title, never site scraping                                 |
| `tabs`                 | Local active-tab source following in mounted approved panels, never history collection   |
| `contextMenus`         | Explicit selection/link/page review inbox                                                |
| `clipboardWrite`       | Copy one note, a sharing link or a chosen writing alternative; never read the clipboard  |
| `scripting`            | Attach bundled writing checks to already-open normal tabs; inspect no excluded fields    |
| HTTP(S) hosts          | Local writing and separately allowed enhanced checks, subject to browser/domain opt-outs |
| `sidePanel` (Chromium) | Native persistent panel                                                                  |
| `offscreen` (Chromium) | Host Harper's local worker without opening a tab or exposing it to websites              |
| Exact API/issuer hosts | Authenticated Grove requests and OAuth discovery/exchange                                |

Firefox declares authentication information, website content, browsing activity
and search terms for user-enabled and user-invoked transmission. Enhanced typing
checks require a separate exact-site choice. There is no analytics or general
history collection. Operators must verify these declarations and corresponding
Chrome/Edge disclosures against the final production package and privacy policy.

If Firefox validation reports a `.document().write()` call in `panel.js`, trace
the reported location before submission. The shared Markdown reader bundles
`mdast-util-from-markdown`, which calls `micromark`’s document tokenizer and
writes preprocessed Markdown to that tokenizer, not to a browser DOM document.
If the report points to that call, explain it in the reviewer notes and provide
buildable source from the exact submitted tag. To prepare the separate source archive,
clone `https://github.com/Automattic/harper.git` at `v3.2.0`, then run:

```sh
bash scripts/package-browser-reviewer-source.sh <grove-commit-sha> <harper-checkout> reviewer-source.tar.gz
```

The archive includes the extension build inputs and licenses, pinned Harper sources,
Rust and JS lockfiles, and the upstream WASM build recipe. Follow `BUILD.txt` inside
the archive and compare rebuilt ZIPs before store submission.

## Shared implementation notes

Webapp, extension, API and worker share `@lib/shared` as the single source for
note limits (`NOTE_CONTENT_MAX`), Markdown parsing (`parseNoteMarkdown`), note
titles (`noteTitle`/`sharedNoteTitle`), share durations and public share URL
validation (`parsePublicShareUrl`). Do not re-implement these in package code;
`tests/src/shared-drift.test.ts` fails on direct `mdast-util-from-markdown`
imports in the webapp or hardcoded `6000` bounds.

Reviewer checklist: install the matching package; check an eligible textarea while
signed out; disable checks browser-wide and for a domain plus its subdomains;
verify sensitive-field exclusions and correction copy/replace/Undo. Sign in with an operator-approved
disposable identity; approve a narrow Personal/notebook read/write grant; create a
note and review a selection/link capture; search/read/copy it with its result menu;
approve sharing separately and create/copy/revoke a disposable note link; verify
read-only/revoked access, unknown-save
recovery and sign-out across panels. Reopen after a browser restart and sign in
again, reconciling any opaque receipts before repeating a save. Never put reviewer
credentials in the package, repository, PR or local plans. Store submission,
developer-account ownership, IDs, signatures, fees and publication require explicit
operator action; these materials do not execute it.
