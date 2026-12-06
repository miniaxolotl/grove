# Webapp writing checks

## Word choices and compact review — 5 December 2026

| Grammar                                                                                 | Word choices                                                                                          | Preview                                                                                 |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![Both repairs for “Despite of” appear below the explanation](compact-grammar-card.png) | ![The selected word and its two alternatives with independent Copy actions](compact-word-choices.png) | ![Preview status and Switch to Write in the compact review](compact-preview-review.png) |

Playwright Chromium, actual dashboard components at `ad6be40` with local writing
checks and synthetic word-choice responses. The first two are card crops at the
default desktop viewport (1280 × 720); Preview is a dialog crop at 390 × 844.
The browser checks that an adjacent-space click keeps the caret where it lands,
an unconfirmed generation is recovered by request ID, and one Undo restores the
selected occurrence. The earlier card is shown below. These captures use no
live provider or production notes.

## Focused corrections — 4 December 2026

| Before, 390px                                                                                      | After, 390px                                                                                        | Short, 320px                                                                                              | Desktop, 1440px                                                                                       |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| ![Earlier card with generic explanation and three equally prominent fixes](focused-before-390.png) | ![Affected passage and one primary fix with secondary choices under Options](focused-after-390.png) | ![Short viewport with source visible above the card and keyboard focus on Options](focused-short-320.png) | ![Correction card using the surrounding Grove editor surfaces and controls](focused-desktop-1440.png) |

The matched 390 × 900 pair uses the same synthetic note and typo. Baseline:
`7b08936f40c3ba9930653864582a4eec1685c401`; after: website runtime
`92b6003`, with browser-test refinements committed through `af3adcc`. Local Next.js
production build `ZHAclAQwqM55qAMK8EteN`, Playwright Chromium `156.0.8078.4`.
The additional views are 320 × 480 and 1440 × 900. These are actual
fixture-backed components and bundled local checks, not mockups or production auth.

The card keeps the selected line visible, wraps context/replacements and uses one
primary fix. Options holds alternatives and Add word; opening all-issues review
removes the card before showing the existing modal. The focused journey verifies
internal scrolling, Escape through Options, editor return focus, viewport bounds
and no axe violations. Apply and native Undo retain exact Markdown.

The full Chromium suite passed. Canonical WebKit passed its unchanged journeys;
writing initially exposed test shortcuts based on the Linux runner rather than
the emulated iPhone. All 31 writing/enhanced cases passed after resolving Undo/Redo
from the browser platform; the PR retains both attempts and exact-source checks.
No physical-device/onscreen-keyboard, screen-reader, human usability study or
live-provider acceptance is claimed. The webapp remains light-themed; AI rewrite
tools remain extension-only. Historical captures below are unchanged.

## Languages and regions — 30 November 2026

| ![German Switzerland writing settings on desktop](regions-settings-1440.png) | ![Paired selectors at 390px with a dark system preference](regions-settings-390.png) | ![Stacked regional controls at 320px](regions-settings-320.png) | ![French Canada guest checker flags the typo but accepts GitHub and Shopify](regions-guest-french-1440.png) |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |

Local production build `GmneCvy2VoveSehiWLy21` on
`feat/writing-languages-regions`, with the source and captures committed together.
Includes the merged product-copy cleanup; earlier pre-integration captures were
replaced after review. Playwright Chromium, synthetic workspace HTTP responses
and real bundled workers.
Viewports: 1440, 390 and 320 × 1000; settings/form crops, not complete pages.
Grove's webapp currently keeps its light interface even with the tested dark
system preference; this is not a dark-theme screenshot. The narrow settings page
scrolls to later controls. No horizontal overflow was observed at these widths.

`writing-locales.spec.ts` verifies remembered regions, independent language words,
cross-tab opt-outs, blocked-persistence feedback and manual guest checks without
changing the draft. `enhanced-writing.spec.ts` separately exercises a French
grammar-only request, the selected locale, agreement explanation, Apply and Undo.
The guest fixture has one spelling issue; it does not imply French grammar passed.

This is local component/browser evidence, not hosted authentication, physical-device,
screen-reader or broad linguistic-quality acceptance. The
[regional qualification](../../../development/writing-regions-2026-11-30.md) records
engine/runtime coverage and remaining limits. Historical captures below are unchanged.

## Toolbar review — 26 November 2026

| ![Desktop editor toolbar with spelling and grammar count and restored keyboard focus](toolbar-1440.png) | ![Short phone editor keeps modes and touch actions in two stable rows](toolbar-320.png) | ![Mobile issue list with context and exact or similar corrections](toolbar-review-390.png) | ![Short-screen review scrolls without shrinking its controls](toolbar-review-320.png) |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |

Local Next.js 16.4.5 production build `KyP9qx9_rjbRNhSf_J-hk` on
`feat/ui-ux-implementation`, with the toolbar source committed alongside these
captures. Playwright Chromium; synthetic workspace and bundled Harper worker.
Viewports: 1440 × 900, 320 × 480 and 390 × 900. The synthetic note contains two
“teh” occurrences and a repeated “the”; no real note or provider account is shown.

`packages/website/tests/writing.spec.ts` checks existing and newly found issues,
exact and similar Apply/Ignore, alternative disclosure by keyboard, unchanged
Markdown/code/link destinations, one-step batch Undo, session-only ignores,
offscreen text selection without remounting the editor, retained manual-mode
feedback, paused checks and failed-check recovery. It measures the narrow toolbar
at no more than 100px, its review action at least 44 × 44px and no horizontal
overflow. The short dialog requires vertical scrolling for later controls/issues.

These are component-fixture and local-engine checks, not real authenticated
router, physical-device, screen-reader, hosted checker or production acceptance.
The existing bounded-check limits remain in the [writing guide](../../../webapp-writing.md#privacy-and-limits).
Older captures below retain their historical engine and interface provenance.

## Guest suggestions

![Web checker reports only “onyl” in a technical note about a read-only datastore](compound-web.png)

The same synthetic sentence is shown in the [installed extension](../browser-extension/compound-card.png).
The mobile guest checker lists one issue; Watchlist, serializer, and datastore are accepted.

![Watchlist and watchlists accepted, with only the typo “teh” reported](watchlist-check.png)

Guest checker on a local production build, Chromium at 390 × 844 (form crop).
The synthetic film note exercises a heading, running text and a plural.

![The guest checker quotes “the” and “notebok” beside their explanations](guest-writing-messages-320.png)

Local Next.js production build of `fix/guest-writing-excerpts`, Playwright Chromium.
`guest-writing-excerpts.spec.ts` submits “Please bring the the notebok.” using
the keyboard and checks each word with its explanation. Captures: 320 × 750
(above), [390 × 844](guest-writing-messages-390.png), and
[1440 × 900](guest-writing-messages-1440.png). The test also exercises missing
and extra spaces, literal angle brackets, and a long word. These checks use
the bundled English dictionary, not a live site or a physical device.

## Note editor

Historical captures from the pre-Harper release, from `packages/website/tests/writing.spec.ts` (Playwright,
fixture-backed, real engine + pinned `dictionary-en` 4.0.0 served from
`/dictionaries`). Draft: “This is the the test of teh checker …” — the
repeated “the”, “teh”, “All of the” and “in order to” are flagged; “an hour”
and “a university” correctly abstain.

| ![Suggestion card with replacements, Ignore, Add word and All issues](writing-card-1440.png) | ![Underlines at 390px with footer count](writing-underlines-390.png) | ![Settings → Writing at 390px](writing-settings-390.png) | ![All-issues list at 390px](writing-list-390.png) |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------- |

- `writing-card-1440.png` — anchored Spelling card: the obvious fix first
  (**the**, not ten/eh), explanation, Ignore / Add word / All issues. One
  click applies with native Undo; Escape or × returns focus to the editor;
  card flips above the issue near the viewport bottom. Stale sources ask for
  a recheck instead of editing.
- `writing-underlines-390.png` — red wavy spelling vs dotted green grammar
  underlines; quiet footer count (“4 suggestions”), no success panel.
- `writing-settings-390.png` — Settings → Preferences → Writing: master,
  spelling, grammar, as-you-type and highlight switches; rules and dictionary
  behind disclosures. Device-local; extension dictionary stays separate.
- `writing-list-390.png` — Alt+Enter issue list with human explanations,
  keyboard accessible, Escape returns to the editor.

Flow coverage (asserted, not just pictured): underline click → card → apply →
Ctrl/Cmd+Z restores the original; All-issues navigation; disabling Spelling
removes only spelling underlines while grammar remains; the
`data-grove-native-writing` marker is present so the installed extension
stands down on Grove pages.

## Typing while the guest checker loads

![The guest checker has checked the draft entered before JavaScript loaded](guest-writing-hydration-390.png)

Local Next.js production build of `fix/guest-writing-hydration`, Playwright Chromium,
390 × 844. `guest-writing-hydration.spec.ts` holds the page scripts, enters
“The notebook is ready.”, releases the scripts and checks the draft without a
second edit. The screenshot shows the resulting status. This verifies simulated
slow loading on a local build, not physical-device or live-site performance.
