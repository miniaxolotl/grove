# Files experience refinement

## File previews

Review follow-up on `c72a2a5e` plus the preview changes in this revision.
Production CSS build `M5nsqfS6dGB13B0v7kQB9`, Chromium `156.0.8078.4` and
supported-container WebKit `27.2`. Expand a file and choose **Preview** to open
a content-sized native dialog. Closing restores focus and the list position;
locations and original downloads stay available without leaving Files.

| Image, 390×844                                        | Document text, 320×844                                         | Recording, 320×844                                                             |
| ----------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| ![Authenticated image preview](image-preview-390.png) | ![Bounded prepared-document excerpt](document-preview-320.png) | ![Original recording with native playback controls](recording-preview-320.png) |

The fixtures use a synthetic 640×400 PNG test card, a one-second generated WAV,
prepared garden-reference text and disposable identities. No personal files or
live identity providers are used. Document previews are escaped, bounded text,
not embedded PDF/DOCX/HTML or later edited note content. Recordings do not autoplay.
Media preserves the authorized retained revision and rechecks its existing reader
on each open/explicit refresh, including WebKit's decoded-media-cache recovery.

Real API, non-owner PostgreSQL roles, extraction workers and a private local
original store were exercised at 1440/390/320px in both engines. Checks include
on-demand content, original bytes, image failure/retry and revocation, playback,
keyboard return, scoped filters, sampled WCAG/overflow and page errors.
Separate four-width probes cover pending/unavailable/error states, repeated
activation, escaped untrusted text, denied refresh, focus and late-read dismissal.
These checks do not qualify physical input, native Safari devices, screen readers
or live accounts. Browser-native audio controls retain their platform appearance.

## Earlier ledger captures

Refined file ledger: compact expandable storage, global sorting, location-aware
search, filter disclosure/active chips and notebook paths. Current desktop and
mobile captures use synthetic identities/documents only, real API/PostgreSQL,
extraction workers/private original store and production CSS.

`scripts/testing/files-browser.mjs` checks newest/name/size controls, notebook/name
search, temporary/image/context filters, exact original bytes, keyboard expansion,
unclipped notebook-root links, source removal, WCAG A/AA, overflow and page errors.
Both Chromium and supported-container WebKit use1440/390/320px. Storage counts evolve
between viewports as originals are removed/replaced; no retained bytes are refunded.
The390 capture uses normal scrolling to the expanded locations;320 starts at the top.

| Desktop ledger                         | Notebook locations                   | Compact mobile start                   |
| -------------------------------------- | ------------------------------------ | -------------------------------------- |
| ![Desktop file ledger](files-1440.png) | ![Notebook locations](files-390.png) | ![Compact mobile start](files-320.png) |
