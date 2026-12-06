# Writing checks in the webapp

The note editor, guest checker and extension support regional English, French and
German spelling on your device. US English is the initial choice. In notes,
checks run after a typing pause and saving never waits for them. The guest checker
stays manual and never uploads its draft.

| Language | Regions                                                                     | On-device grammar                 |
| -------- | --------------------------------------------------------------------------- | --------------------------------- |
| English  | United States, Canada, United Kingdom, Australia, New Zealand, South Africa | US, Canada, UK and Australia only |
| French   | France, Canada, Belgium, Switzerland                                        | Unavailable; spelling only        |
| German   | Germany, Austria, Switzerland                                               | Unavailable; spelling only        |

Harper handles the four English grammar varieties. The remaining regions use
bundled Hunspell dictionaries, not an English grammar fallback. French regions
share the reviewed French spelling dictionary; the selector does not claim
exclusive regional vocabulary. German Switzerland uses its own Swiss data and
does not normalize `ß` into `ss`. These are writing preferences, not interface
translation or automatic language detection.

See the [reviewed controls](design/screenshots/webapp-writing/README.md#languages-and-regions--30-november-2026)
and [scoped regional qualification](development/writing-regions-2026-11-30.md).

## Reviewing suggestions

On the guest checker, you can start typing while the page loads. Once the
checker is ready, choose **Check writing** without having to edit the text again.

- Spelling issues use a red wavy underline; grammar uses a dotted amber one.
  Color is never the only signal: every issue identifies its category and text.
- Choose **Spelling and grammar** in the note toolbar, or press **Alt+Enter**,
  for the current issue list. The toolbar shows the number of found suggestions;
  existing notes are checked as well as newly edited prose. The list stays open
  as results arrive and shows every currently found spelling and grammar issue,
  its surrounding text, useful grammar explanation and available replacements.
  On narrow editors, modes and tools occupy two stable rows to keep the
  spelling/grammar control and other touch targets usable. Additional replacement
  choices are behind **More suggestions** in each issue, not hidden in a new page.
- Choose a correction to change just that occurrence. **Replace N matches** changes the
  currently found occurrences with the same exact text, rule, explanation and
  offered replacement in one Undo step. It is not a global find-and-replace:
  protected Markdown, other wording and ignored occurrences are untouched. All
  ranges and any required enhanced-check consent are revalidated before the
  atomic edit; a stale batch is refused rather than partly applied.
- **Ignore** hides one occurrence; **Ignore N matches** hides matching issues
  already found in this note. These ignores last only in the current editor
  session, follow unrelated edits, and do not add dictionary words or disable a
  rule. **Go to text** closes the list, scrolls to and selects the exact issue
  in the existing editor without changing the text or its Undo history.
- Click an underline or double-click a flagged word for its compact card: the affected passage, the primary fix,
  and **Ignore** and **All issues**. Two short grammar repairs can appear together.
  **Options** holds any remaining replacements
  and **Add word** for spelling. Grammar keeps its useful explanation; obvious
  spelling issues do not repeat a generic warning. For example, **Despite of**
  offers **Despite** and **In spite of** with the reason for the change. Clicking
  elsewhere in the editor closes the card and leaves the caret at the click. The selected occurrence is
  highlighted without changing the draft or its selection.
- The card fits beside the source line and repositions as its options or viewport
  change. Scrolling inside it does not dismiss it. Escape closes Options first,
  then the card; Close returns to the editor. All issues replaces the quick card
  with the existing review dialog, not a second active overlay. If the source
  leaves view or a safe placement is unavailable, use the toolbar review instead.
- One click applies a replacement to that exact range only, with normal Undo.
  You can correct a word in Markdown image alt text without changing the image
  link. A suggestion whose replacement would cross masked inline code is omitted.
  Editing closes stale cards; a stale action is refused rather than editing newer
  text. The quiet status in the editor footer shows
  the current count, or **Retry writing checks** when the local checker could not
  load. When checks are off or the note is empty, it shows nothing rather
  than a success panel.
- The editor checks visible prose against its Markdown source. You can correct a word inside a heading, formatted link label, or table cell without rewriting the surrounding Markdown. Code, link destinations and markup are protected. Suggestions arriving after a newer edit cannot replace the newer text.
- **No suggestions in the checked text** describes only the checked scope, not
  a complete grammar guarantee or confirmation of enhanced checking.

## Settings → Writing

Writing is under **Settings → Writing**. Open **More writing options** for
typing, highlighting, and individual rule preferences. Each control applies
immediately and stays on this device:

- **Writing assistance** master switch, **Spelling**, **Basic grammar**,
  **Check as I type** and **Underline suggestions** (off keeps the accessible issue
  list while removing underlines).
- Turning off **Check as I type** discards a pending automatic check. Use
  **Check writing** when you want results in manual mode.
- **Advanced rules**: switches for the selected language's available rules. Turning a parent off keeps
  the individual choices for when it returns.
  Local child controls are nested under the master and paused while it is off;
  a checked child records the saved choice, not an effective running check.
- **Writing language** and **Region** restore the last region chosen for each
  language. Switching clears stale suggestions and session ignores, not drafts,
  personal words, rule opt-outs or consent. The extension has an independent choice.
- **Personal dictionary**: save up to 1,000 names, brands and terms across all
  three language lists. English regions share one list; French and German words
  are separate. Case,
  straight or curly apostrophes, and equivalent forms of accented letters count
  as the same entry. English names also cover their possessives.
  This list is separate from the browser extension’s dictionary until a shared
  store lands; adding the same word in both places is expected for now.

The versioned web store preserves existing English preferences and words. Before
the first non-US choice, confirm that other older Grove tabs were closed or
reloaded: a storage-key upgrade cannot retire code already running in a tab.
An old-format guard pauses subsequently opened old clients; legacy interference
or an unknown saved locale pauses checking until a valid region is reselected.
Cooperating tabs serialize short writes with Web Locks. If storage or locking
is unavailable, a real tab-local choice is retained and labelled as unsaved;
a conflicting durable update pauses that tab rather than overwriting it.

Grove also recognizes a small bundled list of product names, including Excalidraw,
Canva and ClickUp. These entries use no personal-dictionary space. Recognition is
limited to approved spellings; it does not hide nearby grammar errors or apply
automatic brand-name corrections. Local and enhanced checks use the same list.

## Privacy and limits

- Guests can use the [web writing checker](https://grovenote.app/writing)
  without an account. **Check writing** pairs each explanation with the word or
  phrase it refers to. For a spacing issue, it names the gap and shows the
  text that follows it. Text is checked locally and
  is not saved; note storage, account preferences and Ask Grove still require
  sign-in.

- Local checks never send keystrokes, prose, dictionary words or results
  anywhere. The web app loads its own Harper worker and WebAssembly assets. An initialized worker is reused across edits.
  Spelling and grammar checks are unlimited on every plan.
- Bundled engine data includes separate licensed regional spelling assets. Their
  [source, notices and replacement instructions](../lib/shared/data/writing/README.md)
  travel with the assets; no third-party dictionary download is needed. This does
  not grant enhanced checking.
  Worker replies are bound to the asset revision and language. An incompatible
  cached worker fails closed rather than reporting another language's results.
  Dictionaries and Harper's WASM bytes are bounded and hash-checked before use.
  A never-loaded language may need its first-party assets while online; previously
  loaded assets are not a promise that a new page works offline.
- Protected Markdown spans are excluded from edits. A spelling-only pass says
  **No spelling issues found**, not that grammar passed. With local spelling off
  and no local grammar engine, no empty success is reported.
- Checks are bounded to the existing local-check window (6,000 characters or
  the selected eligible paragraph for longer drafts) and up to 50 suggestions
  per pass. At the suggestion limit, the list explains that resolving issues
  and choosing **Check writing** can reveal more; it never claims an exhaustive
  grammar guarantee. Paused, checking and failed checks have distinct messages.
  Opening the toolbar does not enable checks or grant enhanced-grammar consent.
- In Preview, **Switch to Write** returns to the draft when editing is permitted.
  Read-only notes and disabled checks show their own status. Opening the review
  does not change writing preferences.

## Word choices in signed-in notes

Double-click an ordinary English word, or select the whole word and press
**Alt+Enter**. Selecting part of a word does not offer synonyms or opposites.
Opening checks availability without sending text. Choose **Synonyms** or
**Opposite words**; opposites deliberately change meaning. First use shows the
provider and asks for consent. Only the selected word is sent, without the sentence
or note. Choose an alternative to replace that occurrence with native Undo, or
**Copy** to leave the draft alone. Edits, departure and expiry invalidate the choices.
If a request is not confirmed, **Check status** reads the same request.

Consent belongs to the signed-in account, separately from enhanced grammar and
the extension. Withdraw it under **Options** in the word-choice card. Requests
use the existing [writing allowance](billing.md); local corrections remain unlimited.
Guests stay local-only. Sentence rewrites remain an extension tool.

The [schema rollout](operations/schema.md) applies `20261205_062_web_word_choices`
before the API and worker update. Existing extension rows and grants keep their
connection IDs. Roll out the new worker before enabling website generation: an
older worker cannot authorize a website request. `/v1/word-choices/` accepts website sessions; queued work, status and
cancellation are session-bound. Changing the provider, revoking consent, account
restrictions and session expiry fence results. The website does not use extension
connection IDs. `pnpm test:writing:service` covers consent isolation, queueing,
worker completion and cancellation with disposable PostgreSQL and synthetic output.

## Enhanced grammar in signed-in notes

Where the private LanguageTool service is configured, signed-in writers can enable **Enhanced grammar** in Writing settings. It is off by default. An enhanced check sends one eligible paragraph to Grove's private checker; it never sends the complete note, a link destination or the personal dictionary. Masking Markdown is not anonymization: the words you wrote in the paragraph are still sent. Guests use local checks only. The [extension's enhanced checks](browser-extension.md#enhanced-spelling-and-grammar) require their own connection/site grant, independent of the webapp's account setting.

When the private service is not configured, enhanced checks are unavailable and existing opt-ins can still be revoked in Settings.

Enhanced requests carry the selected canonical locale and enable only its
reviewed spelling/grammar rules. French/German agreement explanations do not use
English a/an guidance. An older API rejecting a region leaves the local region
unchanged; clients never retry the paragraph as US English. AI sentence tools
remain English-only and changing the region does not grant AI permission.

Manual and automatic checking are separate choices. Corrections from both engines use the same editor underlines, issue list and Undo history. Saving does not depend on either engine. If hosted checking is busy or unavailable, local feedback remains available. Turn off Enhanced grammar to stop sending paragraphs.

## No double checking

When the webapp’s proofing is active, the page advertises it and the installed
browser extension stands down on Grove pages: exactly one writer owns the
editor, so underlines, cards and replacements never appear twice or fight over
the caret. If webapp checks are off, the page stays quiet — the extension still
stays out on Grove pages rather than injecting a second layer.

## Verification

`packages/website/tests/writing.spec.ts` covers correction/Undo, one primary fix,
Options and keyboard dismissal, scrolling within short cards, selected text and
the single-overlay handoff to review at 1440, 390 and 320px. The canonical
WebKit qualification includes both writing and enhanced-writing journeys;
`enhanced-writing.spec.ts` separately checks consent, bounded paragraphs,
locale/range integrity and late replies. The guest checker and language settings
retain their own regression suites.

Use the [shared browser procedure](development/testing.md#website-and-browsers)
against a built website. [Reviewed synthetic captures](design/screenshots/webapp-writing/README.md)
record the build, viewport and remaining acceptance limits. Fixture checks do not
establish physical-keyboard/onscreen-keyboard, screen-reader or live-provider
acceptance.
