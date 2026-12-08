# Ask Grove tools — visual verification

## History while offline

![Conversation History with “seedlings” in the search field and “Waiting for a connection…” below it](history-offline-390.webp)

Chromium at 390×844 with a synthetic History fixture. The search starts while
offline and returns zero matches after reconnection.

## Starter questions inside the conversation

| Desktop (1440×900)                                                                              | Phone (390×900)                                                                      |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| ![Three starter questions in the conversation above the message box](inline-starters-1440.webp) | ![Starter questions wrap above the message box on a phone](inline-starters-390.webp) |

The message box sits at the bottom of the console, with effort, Tools and Send
inside it. Selecting a question focuses the unsent draft; clearing it restores
the choices.

## Opening, waiting for a reply and recovery

| Opening Ask                                                                           | Opening a saved conversation                                                      | Reply in progress                                                       |
| ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![Phone shell with a compact header and an inert message box](route-opening-390.webp) | ![Desktop transcript placeholders above the disabled composer](opening-1440.webp) | ![Reply status and Check status above the next draft](pending-390.webp) |

| Couldn't open                                                                | Ready after retry                                            | Looking up history                                                       |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| ![Error explanation and Retry conversation grouped together](error-390.webp) | ![Garden answer and bottom-aligned composer](ready-390.webp) | ![Finding conversations with placeholder rows](history-loading-390.webp) |

Chromium dashboard fixture at `61e92f6`, production CSS build
`ZeW9xPfVrXSHgordpeCqR`. Desktop is 1440×900; phone is 390×900 (390×844 for
History). A held read, a failed response and a successful retry exercise the
same chat panel. These are synthetic responses, not live-provider or physical
keyboard tests. The captures below document earlier layouts.

## First question on a short phone

![Empty conversation with the question field and Send visible at 320×568](empty-ask-phone.webp)

Google Chrome 158 touch emulation, synthetic dashboard fixture, source `fac0f63`
with production CSS from build `_f7RaQwDpbcj77kPEn67z`. The input starts at
y=370 and Send ends at y=541 before scrolling. This is a short viewport, not a
physical keyboard test.

## Evidence, recovery and answer reuse

Actual components on #392 parent `a01ec7b5` plus this remainder implementation;
production CSS build `yAkTpwU-J1OS-ECjObN0z`. Workspace stylesheet SHA-256:
`1e81b522cc8a4d07cd747230bf1b9ec05faf38dbc370a52ed5d65b87e77c13b9`.
Synthetic review questions, notes, document passages and HTTP replies only.

| Desktop answer actions                                                             | Short-window reading                                                                | Desktop history                                                                | Narrow history                                                                   |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| ![Explicit answer actions beside distinct source evidence](reuse-actions-1440.png) | ![Reading and the reserved Latest reply strip at 320 by 480](reuse-reading-320.png) | ![Title-first conversation rows and separate deletion](reuse-history-1440.png) | ![Readable titles, scope and deletion on a narrow screen](reuse-history-320.png) |

Reviewed reading/history at 1440, 768, 390 and 320px. Latest reply has its own
reserved strip rather than covering selectable text or focus targets. The reference
reader retains six complete body lines (or the whole shorter answer) at 320×480,
alongside desktop, tablet, phone and landscape checks, including expanded drafts
and source-dialog focus return. Short screens still scroll between reading and
composition; these images do not imply everything fits above a phone keyboard.

Actual-component regressions cover authorized plain copying, hidden evidence and
signed-link exclusion, clipboard-denial selection, removal of a manual-copy snapshot
after source access changes, uncached Reload without another send, explicit older
refresh/new-turn revision, file/tool/source blockers, IME and scope-confirmed
100-turn handoff. Source checks never fall back to a retained answer after denial.
The 100-turn fixture is a functional reading benchmark, not a latency guarantee or
a decision to virtualize. No persistent Ask drafts are added.

These are deterministic UI fixtures, not live-provider, deployed-worker,
physical-keyboard or screen-reader acceptance. Earlier captures below retain their
original source/build scope; they are not recaptured as current evidence.

## Per-question effort

Actual components on effort commit `d6af2935` combined with reading commit
`2b5f8ce2`; production build `9TtbrRKjK69swJHvw4iyG`. Synthetic questions and
HTTP replies only. Quick, Balanced and Thorough belong beside the question, with
no backend names. Narrow screens reserve separate effort and utility rows rather
than clipping Send or shrinking its target. Long drafts scroll inside their input;
the full-page reading area remains separate.

| Desktop choice                                                          | Narrow choice                                                           | Completed reply and retained draft                                                          | Expanded formatted draft                                                         |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| ![Plain question effort choices at desktop width](effort-menu-1440.png) | ![The same choices above reachable phone controls](effort-menu-320.png) | ![Thorough remains selected while the next question stays intact](effort-completed-320.png) | ![Scrollable long input with effort and Send reachable](effort-composer-320.png) |

Reviewed 1440, 768, 390 and 320px captures. Exact control bounds caught a narrow
Send-clipping regression that page-overflow checks missed; both that regression
and the formatted-draft resize case passed after repair. Combined Chromium covers
durable queued/working/offline/cancelled/uncertain/completed states, draft/focus and
reading-position stability, citations, history, tools, Apply/Undo and Settings.
Selected canonical WebKit cases also passed. Backend fixtures separately verify
accepted effort, planner/reply sharing, replay and qualified ceilings. These are
not live quality, provider capacity, physical-keyboard or screen-reader acceptance.

The earlier reading and settings captures retain their own provenance below and
in the [settings gallery](../ai-settings/README.md); they do not show this selector.

## Reading with an expanded composer

Actual components on #392 source `3671933b` plus the reading/composer repair,
production website build `FZUJxa3MLdyMCrCdgDvbz`. Stylesheet SHA-256:
`d4ad0a6cac936ed27d524fae479df372f1d57f38a071116ba7aaba985465cb8f`.
Synthetic garden notes, drafts and HTTP replies only; no provider calls or live data.

The full-page console now grows with its controls rather than scrolling them out of
its clipped surface. The conversation remains its own scroller, filling spare room
and retaining at least 240px in these fixtures. At 768×700 and 390×700, the expanded-
draft reading budget rises from zero usable body lines to seven/eight. Reading and
composing are separate scroll positions, not a promise that everything fits at once.

| Expanded reading at 768×700                                                                | Selected-source composer at 390×700                                                  | Reading at 320×480                                                                   | Active edit resized to 320×700                                               |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| ![Answer remains readable with a selected-source draft below it](reading-expanded-768.png) | ![Selected source, restriction and Send remain reachable](composer-expanded-390.png) | ![Short-window answer retains its separate reading area](reading-integrated-320.png) | ![Send remains visible while editing after resize](composer-resized-320.png) |

Existing Chromium cases cover durable queued/working/offline/cancelled/uncertain/
completed replies, tools, documents, history, Apply/Undo and composer editing. The
selected canonical WebKit cases cover retained Ask/history/source-return behavior;
separate actual-component checks exercise active and passive composer resize in both
browsers. Geometry checks include console scrollTop, body lines excluding Latest
reply overlap, overflow, source focus/draft retention and scoped Axe. Stress fixtures
include twelve turns/pins and ready/failed files. The visibility helper never moves
focus or the conversation; it reveals the footer only after typing while that input
is active, and stops when it blurs. Very small viewports still require page scrolling.

This does not qualify physical keyboards, screen readers, live-provider execution,
deployment or the concurrent effort-control follow-up. Evidence/history polish and
persistent drafts are not established by these layout captures.

## Short-window reading

Preserved first-slice evidence on development `bf23a244` plus the original scoped
short-window CSS fallback, build `MGcI-JnNfBYbMmZgT-0sw`, stylesheet SHA-256
`a885abd5a4406764c8a18710b1bedfd7e838495f7cb71c6d7d3a145727910ae0`.
These historical captures use actual components and synthetic responses, not the
current #392 build. The original <=600px-height fallback expanded the 320×480 reader
from 32px to 240px. The current implementation above also handles taller expanded
drafts; these images retain the earlier verification rather than replace it.

| Reading at 320×480                                 | Composer at 320×480                                   | Failed file at 320×480                                                   | Landscape at 844×390                                        |
| -------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| ![First-slice cited answer](reading-short-320.png) | ![First-slice reachable Send](composer-short-320.png) | ![First-slice failed attachment and retained draft](files-short-320.png) | ![First-slice landscape reading](reading-landscape-844.png) |

## Durable reply observation

Actual workspace components with synthetic questions and HTTP replies, based on
`2cf094fa` plus durable turn execution. Production CSS build
`85LjvrbxMqYiX35FGW1mO`; Chromium at 1440/768/390/320 × 900. No provider call or
live identity is pictured. The working, uncertain and completed fixtures are UI
snapshots, not evidence that a cancelled backend command can later complete.

| Desktop working                                                                  | Narrow working                                                           | Narrow uncertain                                                               | Narrow completed                                                                  |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| ![Working reply and the preserved next-question draft](durable-pending-1440.png) | ![Working reply with scoped status observation](durable-pending-320.png) | ![Unconfirmed reply without automatic resubmission](durable-uncertain-320.png) | ![Completed reply with the next-question draft intact](durable-completed-320.png) |

`durable-ask.spec.ts` exercises one accepted POST, queued/working/offline recovery,
committed cancellation and completion at all four widths. Status changes preserve
the mounted composer, draft, position and focused status control. Completion moves
focus from the removed status control to the conversation without scrolling.
Cancel-path main-region Axe A/AA checks and overflow checks pass. Twelve final
working/uncertain/completed captures were reviewed. The scoped run also covers
existing document citations, tool saves, history, Apply/Undo and older-reading
position. Backend disposable-role fixtures separately cover atomic admission,
session/source/lease fences, expiry and erasure; this is not live provider quality,
deployment, physical-device or WebKit acceptance.

## Draft-only question examples — 27 November 2026

Actual Ask components with synthetic HTTP responses on `feat/ui-ux-implementation`,
parent `4e2ac9f` plus the Ask hierarchy changes. Production CSS build
`9U8tIIgcdDZUobDo5nr5b`; Chromium at 1440×900 and 390×900. Reviewed examples
are disclosed with **Try a question**, and the chosen text is still an unsent
draft. No invented conversation or provider result fills the empty reading area.

| Desktop                                                                   | Phone                                                         |
| ------------------------------------------------------------------------- | ------------------------------------------------------------- |
| ![Disclosed desktop examples and unsent message](question-draft-1440.png) | ![Phone draft and secondary examples](question-draft-390.png) |

`ui-ux.spec.ts` verifies disclosure and zero turn requests at 1440/768/390/320px.
Short windows retain a scrollable workspace; expanded ideas can require scrolling
to the composer. These captures are fixture-backed, not live-authenticated or
physical-keyboard acceptance. The earlier tools/provider evidence below is historical.

## Earlier tools verification

UI source: `da27de5`, production website build `FcjGUIgoeCD_xTlv9lqIM`.
Captures use synthetic garden notes and model/search responses, the real
conversation API and a disposable PostgreSQL database with the non-owner API role.
No customer notes, provider credentials or billing pages are pictured.

Reviewed Chromium at 1440×1000, 768×1000, 390×844 and 320×844; WebKit at
390×844 and 320×844 using Playwright 1.64.1 Noble. The six end-to-end journeys
verify independent toggles, draft retention, actual activity, web citations,
note Save/Undo, notebook creation/filing Apply/Undo and sidebar invalidation.
Web search, Research and Manage notes use distinct icons and switches; the desktop
journey also exercises failed-save rollback, refresh recovery and default confirmation.
Tool-menu WCAG A/AA checks and page overflow checks pass in both engines.
Seven focused WebKit history/conversation regressions also pass on the integrated source.

The mobile research captures intentionally scroll to the saved-source section;
organization captures bring the proposed changes into view. The composer remains
reachable while the conversation scrolls. Eighteen captures were reviewed, with
three per row below; the PR shows only a representative preview row.

| Tools                                       | Cited research                                    | Notebook organization                                 |
| ------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------- |
| ![Desktop tools](tools-1440.png)            | ![Desktop research](research-1440.png)            | ![Desktop organization](organize-1440.png)            |
| ![Tablet tools](tools-768.png)              | ![Tablet research](research-768.png)              | ![Tablet organization](organize-768.png)              |
| ![390px tools](tools-390.png)               | ![390px research](research-390.png)               | ![390px organization](organize-390.png)               |
| ![320px tools](tools-320.png)               | ![320px research](research-320.png)               | ![320px organization](organize-320.png)               |
| ![390px WebKit tools](tools-390-webkit.png) | ![390px WebKit research](research-390-webkit.png) | ![390px WebKit organization](organize-390-webkit.png) |
| ![320px WebKit tools](tools-320-webkit.png) | ![320px WebKit research](research-320-webkit.png) | ![320px WebKit organization](organize-320-webkit.png) |

Hosted-provider acceptance is separate from these deterministic visual fixtures:
real Exa Lite and Tavily Basic search/extract calls pass. A final two-turn live
MiniMax + Exa run creates a cited MDN note, then previews/applies/undoes notebook
creation and filing. Initial invalid action shapes and omitted optional fields
led to narrower per-intent schemas and regression cases; general model quality
and physical mobile keyboard behavior are not qualified by this small sample.
