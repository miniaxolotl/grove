# Feature-focused copy

## Document privacy repair — 30 November 2026 UTC

Source `7e5741b`, production build `zYEv2AfhDE4kQ9okIfkzS`, Node 24.21.0 /
pnpm 10.33.0. The actual Ask components use a synthetic `Oak.md` upload before
Send; no live account, file or AI provider is involved.

![Visible AI recipient and retained-original warning before Send at 320px](simplification-document-privacy-320.png)

The visible hint names the AI provider and warns that originals remain after
removal or chat deletion. It wraps without horizontal overflow and remains beside
the attachment and composer at 320px. Browser-emulated evidence is not physical-
device or screen-reader qualification. The PR records final-head checks.

## Removal-first copy — 30 November 2026 UTC

Integrated source `e16f1a3` (development through `a51c77e`), production build
`pw3Yk-h4BCV1dLN42TQSG`, Node 24.21.0 / pnpm 10.33.0. Actual workspace components and
production CSS use synthetic file/account/writing responses; no live note or
provider is involved. The PR owns final-head checks and remaining qualification.

| Files · desktop                                                                     | Files · narrow phone                                                                        | Writing settings · phone                                                        |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| ![Shorter storage explanation and original download](simplification-files-1440.png) | ![Separate retained and available totals, expiry and cleanup](simplification-files-320.png) | ![Basic and enhanced writing controls](simplification-writing-settings-390.png) |

Files retains separate charged storage and available-original amounts, upload
attempts, 24-hour expiry/cleanup and the warning that removing files or deleting
notes does not free retained storage. The filename-origin paragraph is removed,
not hidden elsewhere. Original downloads remain available. Writing settings keep
device-only basic checking, paragraph sending and a separate automatic-check choice.
These are browser-emulated layouts, not physical-device or screen-reader acceptance.

Shared note/notebook before-and-after evidence is in the
[reader gallery](../shared-readers/README.md#reading-hierarchy-polish--29-november-2026).

## Earlier feature-copy evidence — 24 October 2026

Reviewed synthetic captures from application source `a5c438f`, production build
`m-PkJBw56TJORJFzLvZO0`, on Node 24.21.0 / pnpm 10.33.0 (24 October 2026 UTC).
The existing browser fixture bundles real workspace components with production CSS;
API responses contain only synthetic notes/settings. No personal note, recording,
account or production service is used.

| Desktop speech prompts                                             | Phone speech prompts                                   | Narrow preferences                                              |
| ------------------------------------------------------------------ | ------------------------------------------------------ | --------------------------------------------------------------- |
| ![Read aloud and recording transcription prompts](speech-1440.png) | ![Feature-specific prompts on a phone](speech-390.png) | ![Speech preference descriptions at 320px](preferences-320.png) |

Additional reviewed captures:

- [Desktop preferences, scrolled to Speech](preferences-1440.png)
- [AI feature availability](availability-desktop.png)

### Earlier review scope

- Root/site lint, types/builds, nine packaged artifacts, the full 223 Chromium suite
  and the bundle budget pass. Notes entry is 488,014 gzip bytes; editor code stays
  deferred.
- Speech prompts name the feature and link to **AI preferences** rather than
  describing a backend vendor. Both settings links are visibly underlined.
- Preference descriptions explain explicit transcription, reviewing suggested text,
  saved-text narration and the temporary audio lifetime.
- Preference captures show new-account defaults: transcription off, Read aloud on.
  Speech-prompt captures use an existing explicit opt-out. Both engines also verify
  that default-on Read aloud offers **Prepare audio** without preparing or playing
  anything when the note/controls open.
- Ordinary availability copy describes features, not service configuration. Actual
  model/provider values in the synthetic response do not appear in rendered text.
- Chromium and WebKit actual-component journeys pass at 1440/390/320px: rendered
  vendor-name checks, horizontal bounds and WCAG A/AA. The settings link navigates
  correctly; opening controls/preferences makes no write or speech request. An
  unavailable Read aloud prompt names that feature without installation jargon.
  Unavailable public sharing uses the same feature-focused language and makes no
  write when opened.
- Six existing focused iPhone/WebKit settings scenarios pass, including independent
  choices, held saves, drafts, accessibility and both ordinary/operator model views.

The initial speech review reproduced a colour-only inline-link accessibility failure;
the scoped underline correction passes the same unchanged check in both engines.
Local WebKit uses the documented Playwright 1.64.1 Noble container because the host
lacks its system libraries. These checks do not qualify physical-device behavior,
actual transcription quality, provider billing or a production rollout.

See [copy guidance](../../../development/product-copy.md) and
[speech contract](../../../speech.md).
