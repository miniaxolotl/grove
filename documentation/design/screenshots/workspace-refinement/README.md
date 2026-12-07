# Workspace refinement

[Notebook, settings and Ask state gallery](2026-12-07/README.md): before/after comparisons and individual captures of loading, success, failure and recovery.

## Settings, navigation and Ask controls

Chromium captures with synthetic workspace data and a fixture-backed public reader.
The Writing capture uses production CSS build `oTOl3ASkU0ABYoNeBW3Nf`.
The AI settings and [focused heading search at 320px](heading-search-320.png)
use source `7a1e5b5`, production CSS build `e2Kdu-6cjAO24LrDmh7VY`.
Files and Ask use `91f2ed5`, production CSS build `VFQyKGIVl0TuAw3nAtJEd`.
The remaining desktop (1440×900) and phone (390×900) captures use `5061f54`.

| Files and locations                                                  | AI preferences                                                                              | Writing checks                                                                             | Single-section outline                                               |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| ![Expanded upload with Preview and location refresh](files-1440.png) | ![Ask, organization and related-note settings with individual choices visible](ai-1440.png) | ![Local and enhanced checks above the grammar rules and dictionary form](writing-1440.png) | ![One section link without a heading search field](outline-1440.png) |

| Graph on a phone                                                          | Connection list                                                        | Topic filter on a phone                                             | Ask on a phone                                                                  |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ![Overview with a named note and a partial-results notice](graph-390.png) | ![Three connection explanations below the graph](connections-1440.png) | ![Suggested tags inside the filters panel above Done](tags-390.png) | ![Add to question menu beside an editable draft](ask-390.png) |

| New chat | Answer effort |
| --- | --- |
| ![Desktop composer with three visible starter questions](ask-start-1440.png) | ![Quick, Balanced and Thorough choices on a phone](ask-effort-390.png) |

## Settings at phone width

Chromium dashboard fixture with production CSS at `f64a9cc`. The
[device recovery help](recovery-help-phone.webp) opens over a 320 × 560
settings page without changing the recovery preference. The [personal dictionary
detail](dictionary-wrap-phone.webp) shows a long synthetic word wrapping beside
Remove in a 320 × 850 viewport. Both are fixture captures, not physical device tests.

## Restored Account cards

Integrated source `2a92678c`, including development `9a474b51` and the PDF/media
viewer. Production CSS build `9ihmAOzfoVusp6OVqeunb`, Chromium `156.0.8078.4`;
synthetic account/API data. Personal details and connected accounts keep the
earlier bordered card treatment, with their actions below their content.
Draft recovery remains unboxed, without added horizontal section dividers.
Redundant Account-help narration is removed; identities, verification and privacy
consequences remain visible. The earlier divider-based captures below are historical.

| Desktop, 1440×900                                         | Phone, 390×700                                         | Connected accounts, 320×700                                                               |
| --------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| ![Restored desktop Account cards](account-cards-1440.png) | ![Restored phone Account cards](account-cards-390.png) | ![Mixed verification and long identifiers inside a card](account-cards-connected-320.png) |

The connected-account fixture uses two synthetic providers and `.invalid`
identifiers; it does not represent a live linked account. Browser checks cover
empty, loading, unavailable and connected states, keyboard profile actions
and retained recovery warnings. This is not live account-linking, physical-device
or screen-reader acceptance.

## Shared controls and Account sections

29 November 2026. Actual workspace components and real public-reader routes with
synthetic account/API data and production CSS, based on development `1dd1be5` plus
the shared-controls changes in this revision. Earlier evidence below is preserved.

Matched Chromium captures below use baseline build `wjZOkA3eSpGmX05GZ1Psg` and
updated build `Sss02t6N2rhgHKJDRJhOG`, Chromium `156.0.8078.4`. Desktop Account is
1440×900; phone Account and coarse-input Notes are 390×700; reader search is
768×700. These compare the scoped controls/sections, not whole-app redesigns.

| Account: desktop before                                            | Desktop after                                                                                      | Phone before                                                    | Phone after                                                                  |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| ![Earlier desktop Account cards](controls-before-account-1440.png) | ![Aligned desktop Account sections and simplified notebook count](controls-after-account-1440.png) | ![Earlier phone Account cards](controls-before-account-390.png) | ![Phone Account sections with optional help](controls-after-account-390.png) |

| Notes: before                                                    | Notes: after                                                   | Reader: before                                                              | Reader: after                                                                           |
| ---------------------------------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Earlier phone note-row targets](controls-before-notes-390.png) | ![Square phone note-row targets](controls-after-notes-390.png) | ![Earlier reader clear target and subtitle](controls-before-reader-768.png) | ![Square reader clear target without redundant subtitle](controls-after-reader-768.png) |

Additional reviewed states: [keyboard-focused formatting at 320×720](controls-formatting-320.png)
and [connected accounts with mixed verification at 320×700](controls-connected-320.png).
The formatting strip reveals the full control and its inset focus ring without
moving the page/conversation; the draft and Send stay available at the checked size.
This does not resolve the separately planned Ask reading-budget work in short windows.

Icon-only actions use square slots independently of glyph size: 36px for fine
input, at least 44px with any coarse pointer. Notebook collapse/create/row actions,
editor/proofing controls, search clear, responsive Sources/history actions and
Graph controls share that scale. The notebook count is plain secondary text with
correct count grammar; account identity remains without the Private Grove subtitle.
Archive and Note graph identify themselves in mobile navigation. Settings stays last.
Narrow message-formatting actions use one scrollable row so larger targets do not
push Send below a long draft; keyboard focus reveals every action.

This earlier version used aligned personal/sign-in/recovery sections rather than cards;
the review follow-up above restores the owner's preferred card treatment.
Procedural profile instructions live under Account help; identities, verification
states and draft-recovery privacy/deletion consequences remain visible. The public
header drops Read only without adding editing capabilities or changing share scope.

Browser probes cover desktop/tablet/phone, 1023/1024px navigation edges, fine/coarse
input, keyboard focus return, retained labels and forced-colors/reduced-motion
states. Isolated connected-account component fixtures cover empty, loading,
unavailable and mixed verification states with long identifiers. These do not
qualify live account linking, physical input, real Safari devices or screen readers.
Both Chromium and supported-container WebKit `27.2` passed the focused probes on
the updated build. Forced-colors media emulation is not native device/system
high-contrast acceptance. Current exact-head check totals belong in the PR.
Ask reading/citations/history layout, outline rhythm and note ordering remain
separate work; this evidence does not claim whole-app acceptance.

## Contextual approval summary — 27 November 2026

![Permission summary with contextual editors and visible approval actions at 320×640](approval-summary-320.png)

Actual approval form with synthetic HTTP/account data, Chromium at 320×640,
production CSS build `SWTOYpeDBLJvByhY0ZFwJ`, parent `4e2ac9f` plus the contextual
approval changes. The summary's **Edit actions** and **Edit notebooks** open/focus
the existing controls; they never submit approval. The complete-catalog regression
retains narrowed choices through a notebook-read failure/retry and verifies no
approval request until confirmation. The compact initial form keeps Connect and
Cancel fully visible at this size without hiding access consequences.
The contextual summary actions retain the shared 44px targets.

This is browser-fixture evidence, not an account grant, live Clerk install timing,
screen-reader or physical-device acceptance. Earlier captures below are unchanged.

## Earlier workspace review

Reviewed browser-fixture captures using production CSS and synthetic notes. Source:
`e31e438` on `fix/workspace-refinement`, 22 October 2026. Production CSS build
`bb1JRm4mEIK8YwzqY7LrK`; Node 24.21.0 / pnpm 10.33.0 / Playwright 1.64.1.

## Navigation and controls

- [Desktop sidebar](sidebar-expanded-1440.png)
- [Phone sidebar](sidebar-expanded-390.png)
- [Narrow sidebar](sidebar-expanded-320.png)
- [Note drag preview and destination](sidebar-note-drag.png)
- [Desktop note controls](note-read-1440.png)
- [Phone note controls](note-read-390.png)
- [Narrow writing controls](note-write-320.png)

Folder/file icons serve as drag handles. Notebook titles have more room, Commands
and keyboard help share a baseline, and compact desktop controls retain separate
44px touch targets. Flat green/outlined buttons follow the public site's styling.

## Outline and focus

- [Content-sized outline](note-outline-1440.png)
- [Narrow outline](note-outline-320.png)
- [Focus mode with reachable modes and current section](focus-outline.png)

## Ask/Search

- [Desktop pending search](search-pending-1440.png)
- [Desktop results](search-results-1440.png)
- [Phone results](search-results-390.png)
- [Narrow results](search-results-320.png)

Mode and notebook controls align; the search field/status retain their positions
through loading, results, clearing and retry. The full browser suite also checks
short windows, enlarged text, reduced motion, keyboard/touch and accessibility.

## Automatic note continuation

18 November 2026 UTC · `feat/workspace-infinite-scroll` on base `c8de2701` ·
production CSS build `UQ53TPHD8KH8DIXA8T2YF`. Playwright Chromium 1.64.1 rendered
actual workspace components with synthetic notes and mocked cursor responses.

- [Notes after scrolling (1440 × 760)](scroll-append-1440.png): focus moves with
  Arrow Down from the last original row to the first appended row while selection stays active.
- [Notebook sidebar (390 × 640)](scroll-sidebar-390.png): notes 14–19 are
  reachable in the sidebar’s own scroll area; **New note** is still at the end.
- [Keyboard continuation (1280 × 720)](scroll-keyboard-1280.png): with the
  observer disabled in the fixture, Tab reveals the fallback at the list edge.

These are browser-fixture captures, not a live account, physical-device test,
or validation with a native screen reader. The fallback's browser accessibility
tree and keyboard focus state are covered by automated tests.
