---
version: alpha
name: Grove
description: A quiet, notebook-first interface for saving, finding and working with knowledge.
colors:
  primary: "#284C38"
  on-primary: "#FFFFFF"
  primary-hover: "#1C3929"
  paper: "#FAF9F3"
  surface: "#FFFEF9"
  muted: "#536358"
  line: "#D8DFD1"
  support: "#C7DF9E"
  marketing-paper: "#F7F8F5"
  marketing-surface: "#FFFFFF"
  home-ink: "#202B24"
  home-muted: "#535E56"
  home-support: "#E7EDE5"
  home-line: "#DCE2DB"
  workspace-paper: "#FBFCFB"
  workspace-surface: "#FFFFFF"
  workspace-muted: "#535F57"
  workspace-line: "#DCE2DC"
  workspace-sage: "#EDF0EC"
  danger: "#833323"
  danger-surface: "#FFF4F0"
  extension-ground: "#F4F6F3"
  extension-surface: "#FFFFFF"
  extension-ink: "#212722"
  extension-muted: "#535C55"
  extension-signal: "#365F43"
  extension-dark-ground: "#191C1A"
  extension-dark-surface: "#222624"
  extension-dark-ink: "#EDF2E8"
  extension-dark-muted: "#B5C3B4"
  extension-dark-signal: "#B6D5AD"
typography:
  home-title:
    fontFamily: Space Grotesk
    fontSize: 56px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.035em
  marketing-body:
    fontFamily: Space Grotesk
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.65
  marketing-button:
    fontFamily: Space Grotesk
    fontSize: 14px
    fontWeight: 500
    lineHeight: 22px
  workspace-title:
    fontFamily: system-ui
    fontSize: 24px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.025em
  workspace-button:
    fontFamily: system-ui
    fontSize: 13px
    fontWeight: 500
    lineHeight: 20px
  extension-body:
    fontFamily: system-ui
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  shortcut:
    fontFamily: JetBrains Mono
    fontSize: 10px
rounded:
  sm: 4px
  control: 5px
  input: 7px
  md: 8px
  extension-control: 10px
  dialog: 12px
  full: 9999px
spacing:
  xs: 4px
  sm: 8px
  compact: 12px
  md: 16px
  page-inset: 20px
  lg: 24px
  xl: 32px
  section-gap: 48px
  spread-gap: 64px
components:
  marketing-button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.paper}"
    typography: "{typography.marketing-button}"
    rounded: "{rounded.sm}"
  marketing-button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    textColor: "{colors.paper}"
  workspace-button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    typography: "{typography.workspace-button}"
    rounded: "{rounded.control}"
  workspace-button-secondary:
    textColor: "{colors.primary}"
    rounded: "{rounded.control}"
  workspace-button-danger:
    backgroundColor: "{colors.danger-surface}"
    textColor: "{colors.danger}"
    rounded: "{rounded.control}"
  workspace-dialog:
    backgroundColor: "{colors.workspace-paper}"
    textColor: "{colors.primary}"
    rounded: "{rounded.dialog}"
    padding: "{spacing.md}"
  extension-button-primary:
    backgroundColor: "{colors.extension-ink}"
    textColor: "{colors.extension-surface}"
    rounded: "{rounded.extension-control}"
  extension-dark-button-primary:
    backgroundColor: "{colors.extension-dark-ink}"
    textColor: "{colors.extension-dark-surface}"
    rounded: "{rounded.extension-control}"
---

# Grove design system

## Overview

Grove is an AI notebook for study and thoughtful work. Notes, readings, recordings
and source-linked answers lead; connecting an agent is an optional extension of
the notebook, not the visual identity of the product. The interface should feel
calm, readable and dependable. Make the person's writing the most prominent thing.

The signature is the approved two-leaf **Sprout** symbol with an outlined uppercase
Space Grotesk wordmark. Reuse the supplied SVGs and proportions; do not typeset a
replacement or draw another leaf. See the [identity guide](documentation/design/grove-sprout.md).
The kit's “Good ideas. Room to grow.” is a tone reference, not another label to add
to every screen. Use notebook pages, journal fragments and calm related-note
diagrams rather than generic assistant imagery.

This file follows the [Stitch DESIGN.md specification](https://stitch.google.com/docs/design-md/specification).
Its tokens describe the existing system, not a redesign or a generated stylesheet.
They are exact values for the named scope; they do not flatten every page into one
theme. Update this reference with the owning styles when changing shared rules.
Feature behavior, consent and recovery remain in their topic guides.

The [marketing kit](packages/website/design-kit/README.md) owns supplied artwork,
font licenses and asset provenance. Its Collection 04/05 exports are identity
references, not instructions to restore older layouts or duplicate their copy.
Keep editorial artwork distinct from authentic product captures and label samples.

Style ownership:

- Brand masters: `@packages/website/design-kit/tokens.css`.
- Public-site overrides: `@packages/website/src/app/family-finish.css`.
- Homepage composition: `@packages/website/src/app/composition.css`.
- Workspace: `@packages/website/src/app/app/dashboard.css` and its adjacent styles.
- Browser panel: `@packages/browser-extension/src/panel.css`.

Read the actual cascade before reusing a class. The root layout imports brand,
public chrome and composition overrides after the base styles; app layouts add
workspace styles. Earlier marketing rules are not necessarily the rendered result.

## Colors

**Forest green** (`primary`) is the enduring brand anchor: wordmark, primary
actions, links and workspace ink. **Ivory paper** (`paper`) and **warm white**
(`surface`) are the master identity surfaces. **Muted green** supports secondary
text; **support** is a pale highlight, not a text color on white.

Apply the scope-specific palette:

| Scope                                | Ground and surface                      | Text and supporting roles                                                             |
| ------------------------------------ | --------------------------------------- | ------------------------------------------------------------------------------------- |
| Brand artwork                        | `paper`, `surface`                      | `primary`, `muted`, `line`, `support`                                                 |
| Public marketing and account entry   | `marketing-paper`, `marketing-surface`  | Brand ink and accent; page-specific overrides remain local                            |
| Notebook homepage                    | Public paper and white                  | `home-ink`, `home-muted`, `home-line`, `home-support`; actions retain the brand green |
| Signed-in workspace and its overlays | `workspace-paper`, `workspace-surface`  | `primary`, `workspace-muted`, `workspace-line`, `workspace-sage`                      |
| Browser panel                        | `extension-ground`, `extension-surface` | `extension-ink`, `extension-muted`, `extension-signal`                                |
| Dark browser panel                   | Corresponding `extension-dark-*` values | Dark ink is light text, including the primary button fill                             |

The website and account entry stay light; adaptive favicons do not imply a dark
website theme. The extension follows the browser's scheme unless overridden in
its appearance settings. Its stylesheet owns additional border and status colors.
Do not transplant its dark palette into the website.

Use red for errors/destructive actions, not decoration. Communicate status with
words and icons as well as color. Pale line tokens separate surfaces; they are
not automatically sufficient to identify a standalone control. Check actual
foreground/background pairs, focus and control boundaries against WCAG AA.

## Typography

**Space Grotesk** is the public and account-entry typeface, loaded locally at
400/500/600/700. The loader and CSS variable are misleadingly named `publicSans`
and `--font-public-sans`; the bundled font files are Space Grotesk. Do not introduce
Public Sans based on that identifier. See `@packages/website/src/lib/public-font.ts`.

**System UI** is the workspace and browser-panel interface face. Preserve the root
stack: `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`.
Marketing fonts stay scoped to their layout wrappers.

**JetBrains Mono**, locally bundled at 400/500, is for code and keyboard shortcuts,
not ordinary note metadata or decorative labels. `font-editorial` is an alias,
not a request to introduce a serif font.

- The `home-title` token is the desktop upper bound. Its actual size is
  `clamp(36px, 4.1vw, 56px)`; below 768px use `clamp(34px, 8vw, 46px)`.
- Homepage section titles use `clamp(26px, 2.5vw, 34px)` at 600; other public
  pages retain their own restrained heading scale.
- Workspace page titles use `workspace-title`; dialogs use 18px/1.4 at 600.
- Public body copy uses 16px/1.65. Compact controls and previews have their own
  smaller styles; do not use preview text sizes for a full reading surface.
- Keep public prose near 65 characters per line and never let long note titles
  or unbroken URLs widen a layout. Balance headings; allow body copy to wrap.
- Use sentence case. Uppercase belongs to the approved logo, not every label.

## Layout

The public site is a plain introduction beside a useful notebook example, not a
dashboard of feature cards. Keep content left-aligned, with a clear signup action.
The homepage's desktop spread is approximately `0.95fr / 1.05fr`, with a fluid
32–64px gap. Stack it below 768px. Public page containers use the full width with
`clamp(20px, 3.34vw, 48px)` horizontal padding.

```text
Public desktop                   Workspace desktop
Logo       Navigation  Account   Notebook rail | Note list / reading / editor
Introduction | Notebook example                | Contextual actions
Features, pricing, FAQ                         | Local feedback
Footer
```

Use a 4px-based spacing vocabulary, usually 8/12/16px between related controls,
20/24/32px within content regions, and larger gaps between distinct sections.
Tokens are a reusable subset, not a claim that every existing margin is identical.

The workspace is denser: a 264px rail, increasing to 280px at 1280px, beside a
`minmax(0, 1fr)` main track. Below 1024px it becomes a single-column layout with
compact notebook navigation. Preserve reading/editor space rather than squeezing
the desktop rail onto a phone. The extension has a persistent frame around its
scrolling view, not a miniature marketing page.

Page content fills the space between its gutters and any visible navigation or
outline, including during loading, empty and error states. Keep reading measures
on prose and size popovers and dialogs for their contents. In the notebook
directory, align the title actions, search, sort and row menus to that same width. On phones,
give search its own row above the count and sort control. In the rail, keep
the notebook name and count together; the Organize and Create buttons wrap
as a pair if the rail is too narrow.

Reserve feedback space and stable controls. Public sample states share intrinsic
grid tracks so switching notes or answers does not move the surrounding page.
Inactive examples must also be inert and hidden from assistive technology.
Review desktop, 390px and 320px layouts, short windows, zoom and long content.
See [interaction invariants](documentation/development/stable-interactions.md).

## Elevation & Depth

Use tonal surfaces, spacing and fine dividers for hierarchy. Homepage notebook
previews and public product stages are flat; do not add card shadows simply
because an earlier base class includes one.

Reserve stronger elevation for transient UI. The shared workspace dialog uses
`0 16px 48px #15251b26` with a `#15251b42` backdrop. Keep these rules in
`@packages/website/src/app/ui-controls.css`, not a new parallel shadow system.
Do not use glow, glass or gradients as the default container treatment.

## Shapes

Corners express scope and hierarchy, not one universal rounding:

- 4px: public buttons and compact sample selectors.
- 5px: workspace buttons and icon controls.
- 7px: standard workspace inputs and search fields.
- 8px: public notebook preview and common content containers.
- 10px: browser-panel buttons.
- 12px: workspace dialogs and the extension's general container radius.
- Fully rounded shapes: existing badges, avatars or compact chips, not every CTA.

Use the existing icon set and stroke treatment. Decorative icons do not need an
accessible name; icon-only actions do. Preserve the real logo asset independently
of these container rules.

## Motion & Micro-interaction

Feedback is local and understated. Workspace launchers use existing 150ms
color/background/border transitions with `ease` timing. Public
buttons use their existing 200ms transitions; there is no universal page animation
duration.

Do not make content wait for scroll reveals. Avoid adding looping assistant
effects or entry animations to ordinary workspace content. Honor
`prefers-reduced-motion`; preserve instant state feedback when motion is disabled.
Keep focus and scroll position stable through saves, searches and disclosures.

## Voice & Content Strategy

Be plain, concise and truthful; use sentence case and outcome-led action labels.
Remove text that repeats its heading, control or result. Follow the owning
[product-copy guide](documentation/development/product-copy.md) for terminology,
states, privacy, dates/counts and accessible names; do not duplicate that policy
here. Shorter copy must still preserve uncertainty, consent and recovery.

## Components

Reuse implementations and their interaction contracts; these tokens do not
replace component behavior.

Give each action one clear home. Keep its result and recovery beside the relevant
content, rather than adding a second toolbar, toast or status panel. Disclose
secondary options instead of duplicating them across views. A disclosure must
contain useful choices, not narration removed from the main screen.

| Component                       | Guidance and owner                                                                                                                                                                                                                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public primary action           | Brand-green fill, paper text, 4px corners; current desktop minimum height 38px, increasing to 44px for coarse pointers. See `@packages/website/src/app/family-finish.css` and `@packages/website/src/app/product-design.css`.                                                                                     |
| Workspace actions               | Primary filled, secondary transparent/outlined, destructive red-tinted. Standard minimum height 36px with 7px/12px padding; preserve existing touch adaptations. See `@packages/website/src/app/app/dashboard.css`.                                                                                               |
| Icon controls                   | 36px, increasing to 44px with any coarse pointer. Keep visible keyboard focus and contextual accessible names. See `@packages/website/src/app/ui-controls.css`.                                                                                                                                                   |
| Inputs and search               | Visible labels, white surfaces, restrained borders and a focus-within ring. Placeholders do not replace labels. Reuse shared search/field behavior before adding a custom field.                                                                                                                                  |
| Dialogs and menus               | Shared 12px dialog corners, viewport bounds and independent overflow. Preserve Escape, focus containment/return and safe-area handling. Search/Commands use the existing palette rather than another modal pattern: `@packages/website/src/app/app/palette.css`.                                                  |
| Notebook rail and lists         | Quiet selected-row treatment, readable hierarchy, bounded long names, contextual actions. Reuse `@packages/website/src/app/app/sidebar.css`; do not turn every row into a raised card.                                                                                                                            |
| Note content                    | Keep Markdown, citations, source attribution and reading actions legible. See `@packages/website/src/app/app/editor.css` and the [workspace guide](documentation/workspace.md).                                                                                                                                   |
| Public examples                 | Label sample content, preserve stable state dimensions and use no account writes. See the [website presentation contract](documentation/website-marketing-05.md).                                                                                                                                                 |
| Browser panel and writing tools | System type, neutral surfaces, Writing / Notes / Search / Settings; category color belongs on affected wording/labels, not decorative rails. Basic checks and explicit AI actions remain distinct. See the [extension guide](documentation/browser-extension.md) and `@packages/browser-extension/src/panel.css`. |

Keep essential warnings out of hover-only tooltips. Disabled, pending, error and
unknown outcomes need distinct behavior, not just lower opacity. Meet WCAG AA
contrast, retain visible keyboard focus and verify target spacing; visual density
is not permission to shrink touch controls or truncate essential status.

## Do's and Don'ts

- **Do** lead with the person's content. **Don't** fill spare space with another
  card, assistant motif, explanation or competing action.
- **Do** remove redundant UI before styling it. **Don't** preserve repeated text
  by moving it into a tooltip, disclosure or toast.
- **Do** keep signup, notebook use and optional agent setup distinct. **Don't**
  make the user configure an integration just to take a note.
- **Do** verify source and rendered states. **Don't** infer current behavior,
  accessibility or provider acceptance from a kit export or old capture.
