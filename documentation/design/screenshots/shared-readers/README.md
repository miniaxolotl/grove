# Shared readers

## Compact notebook navigation

| Find a note · 320×568                                              | After choosing a sibling · 844×390                                                          |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| ![Compact search field above the article](compact-find-phone.webp) | ![Selected note and collapsed notebook contents in landscape](selected-note-landscape.webp) |

Google Chrome 158 touch emulation, signed-out reader with a synthetic notebook,
source `fac0f63`, production build `_f7RaQwDpbcj77kPEn67z`. The empty search
was 66px tall; typing returned a selectable note. Choosing a sibling from
notebook contents put its title at y=248 in landscape. These captures do not
qualify a physical device or keyboard.

[Keyboard selection in a long result list, 320×568](active-search-result-phone.webp)
shows the twentieth result after navigating with Down Arrow. The search field
kept focus and the selected note scrolled fully into view. Synthetic results,
Chrome touch emulation, source `adf75d1`, production build `G5VtIF4EhZ5T5zSnAs0LC`.

## Borderless reading lists — 30 November 2026

Source `2ac21714867197812fa1021c8820310e896c90e6`, production build
`7FKjfqTNw7F_RQELluwGM`, Node 24.21.0 / pnpm 10.33.0. Synthetic notebook,
long nested headings and saved update times; no account or personal content.

| Reading index · 1280px                              | Touch outline · 390px                                 | Keyboard copy · 320px                                                             | Notebook rows · 1440px                                                    |
| --------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| ![Borderless section hierarchy](list-note-1280.png) | ![Expanded touch outline](list-outline-touch-390.png) | ![Visible keyboard focus on a section copy action](list-outline-keyboard-320.png) | ![Aligned note titles and dates after More notes](list-notebook-1440.png) |

The [previous 1280px reader](polish-after-note-1280.png) is byte-identical to the
pre-change capture. The new outline uses chapter spacing, indentation and text
weight rather than rails. Selection and hover cover the whole row, including its
reserved copy column. The desktop outline is 232px wide; full titles wrap without
truncation. Folder/note lists share flat rows and aligned title/date information.

These are actual Chromium captures from the production build. The phone outline
images are cropped to the component and use touch emulation; the 320px image shows
keyboard focus. Expanded outlines retain their bounded scrolling area, so later
sections remain available by scrolling rather than extending the page indefinitely.
The notebook capture includes the second page loaded through **More notes**.

The final rendered inspector reports zero findings at 1440/768/390px. A five-width
interaction probe also checks 320px, full titles, no hover movement, 44px touch
actions, keyboard focus and pagination; expanded-outline and notebook-list audits
have no automated accessibility violations in ten states. Final-head suite results
belong in the PR. Browser emulation does not qualify physical devices or screen
readers. Historical captures below remain unchanged.

## Reading hierarchy polish — 29 November 2026

Synthetic notebook and long/nested headings; no signed-in session or personal
content. Before uses development `1dd1be5`'s reader build. After uses the copy
simplification worktree on that base, production build `alaRAlQqFOabvQrLmssvw`.
The PR must identify the final committed source and its complete verification.

Replayed after integrating development through `a51c77e`: source `e16f1a3`,
production build `pw3Yk-h4BCV1dLN42TQSG`. The three after captures below are
byte-identical to that integrated Chromium replay and were reviewed again.

| Before · 1280px                                           | After · 1280px                                        | Expanded outline · 390px                            | Notebook · 1440px                                             |
| --------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------- |
| ![Outline above the article](polish-before-note-1280.png) | ![Separate reading lanes](polish-after-note-1280.png) | ![Bounded phone outline](polish-after-note-390.png) | ![Notebook folders and notes](polish-after-notebook-1440.png) |

The expanded desktop outline no longer pushes the article below it at 1280px.
Notebook search and contents recede beside the note; nesting and the current
section are distinct. Smaller screens retain native disclosures; the expanded
outline scrolls within its own height. Notebook indexes align search with the
title and group folders separately from notes. Authored titles are not shortened.

The reader cases pass in Chromium, including long/nested headings at
1440/1280/768/390/320px, search/jump, history, slow navigation, revoked candidates,
paging, blocked copying and no-JavaScript section links. The component lint and
rendered inspector report zero findings. The inspector's 320px capture uses an
unusually short viewport; normal-height 320px acceptance uses Playwright instead.
This is browser emulation, not physical-device or screen-reader qualification.

Visual review: the article leads on desktop; navigation is quieter and aligned;
phone reading stays full-width with folded controls. Long outline titles still
wrap rather than truncate. Sparse notebooks remain sparse—no decorative filler
or invented content is added.

## Notebook navigation — 27 November 2026

Synthetic notes, no signed-in session. Application source: `b449cd2` on `de69345`,
production build `OFhGpswO2fZFtNkSh4xVO`. The PR records final verification.
Captures use Chromium at
1440/768/390/320px.

| Notebook reader                                         | Phone reader                                        | Find a note                                        | Slow navigation                                      |
| ------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------- |
| ![Notebook, note and outline](navigation-note-1440.png) | ![Folded phone navigation](navigation-note-390.png) | ![Keyboard note search](navigation-search-390.png) | ![Article-only loading](navigation-loading-1440.png) |

| Notebook                                           | Phone notebook                                          | Tablet                                    | Narrow phone                             |
| -------------------------------------------------- | ------------------------------------------------------- | ----------------------------------------- | ---------------------------------------- |
| ![Notebook contents](navigation-notebook-1440.png) | ![Phone notebook contents](navigation-notebook-390.png) | ![Tablet reader](navigation-note-768.png) | ![320px reader](navigation-note-320.png) |

The article keeps its reading width while notebook contents and the outline fold.
The white ground and neutral selection fills keep the text central. Search
results have no decorative icons or trailing arrows; pagination is a text action.
Only directional navigation and disclosures retain arrows or chevrons.
Selection, focus, slow/error transitions and no-JS links are exercised in
`shared-reader.spec.ts`. Automatic accessibility checks are not physical-device or
screen-reader acceptance. Very structure-heavy Markdown retains the underlying
parser's performance limitation, described in [sharing](../../../sharing.md).

## Earlier reader baseline — 23 October 2026

Reviewed on 23 October 2026 using synthetic content and the production Next build
`mOR8l2vjiPKGV8V3mqXQJ` from this PR's application source (base `e13a58b`).
Node 24.21.0, pnpm 10.33.0, Playwright 1.64.1. Captures are Chromium at 900px height.

The reader keeps one Read only label, the title/date and saved content. Unavailable
links explain possible expiry and ask for a new link. Failures offer one retry.
The promotional footer, repeated sharing label and reader cookie notice are gone.

| Note                                  | Unavailable / expired link                        | Temporary failure                  |
| ------------------------------------- | ------------------------------------------------- | ---------------------------------- |
| ![Shared note at 390px](note-390.png) | ![Unavailable link at 390px](unavailable-390.png) | ![Retry at 390px](failure-390.png) |

| Notebook                               | Nested note                                  | Empty notebook                                     |
| -------------------------------------- | -------------------------------------------- | -------------------------------------------------- |
| ![Notebook at 390px](notebook-390.png) | ![Scoped note at 390px](nested-note-390.png) | ![Empty notebook at 390px](empty-notebook-390.png) |

Desktop: [note](note-1440.png), [notebook](notebook-1440.png),
[nested note](nested-note-1440.png), [empty notebook](empty-notebook-1440.png),
[unavailable](unavailable-1440.png), [failure](failure-1440.png).
Narrow: [unavailable at 320px](unavailable-320.png), [failure at 320px](failure-320.png).

## Verification

- Root lint, types, build and all five packaged artifacts pass; website lint,
  types, telemetry-fixture production build and bundle budgets pass.
- All **40 Chromium** sharing, telemetry, consent/tag-manager and public-site
  scenarios pass. All **five iPhone/WebKit** shared-reader scenarios pass in the
  Playwright Noble container (native host libraries are unavailable).
- Manual browser automation checks all six states at 1440/390/320px: no horizontal
  overflow or WCAG 2A/AA/2.1AA violations. Keyboard skip/focus, enlarged recovery
  text, retry after recovery and consent choices after navigating home pass.
- HTML/Open Graph/Twitter titles and descriptions stay generic on every state;
  no note text, token URLs, canonical URL, author/keyword tags or marketing image.
  Referrer meta and no-store/no-referrer/noindex HTTP headers are present.
- Active notes and notebook navigation work without JavaScript. The installed
  Next version's nested 404/error fallback relies on client rendering; no-JavaScript
  unavailable-state UI is not qualified. A 404 still returns the correct status,
  generic metadata and privacy headers. This change retains that routing behavior.

Existing [sharing](../../../sharing.md) scope, revocation and expiry contracts apply.
