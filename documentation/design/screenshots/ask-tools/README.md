# Ask Grove tools — visual verification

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
