# Files experience refinement

## File previews

Review follow-up on `c72a2a5e` plus the preview changes and integrated development
`a51c77e1` in this revision. Production CSS build `ocqXbCbSrK8GrDsE_6D6o`, Chromium `156.0.8078.4` and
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

## Location refresh recovery

Earlier review follow-up on `457d737` plus #385's location recovery changes,
website build `sNuDgHNoaocShqYiPcc5j`. Chromium 156, 320 × 900, using the real
components/production CSS with one synthetic 100-byte `Reference.txt` upload and
one conversation location. **Refresh locations** remains mounted and focusable
through retry, success and reconnect; pending/paused reads ignore repeat activation.
Global refresh reuses an already-running location read instead of cancelling it.

| Failed location refresh                                                                           | Pending location retry                                                                       |
| ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ![Saved location remains visible beside a local refresh action](locations-refresh-failed-320.png) | ![Focused location action stays mounted while refreshing](locations-refresh-pending-320.png) |

Committed `files-recovery.spec.ts` covers these states and header recovery at
320/390/768/1440px. These are synthetic browser fixtures, not live provider,
physical-input or screen-reader acceptance. Earlier matched header captures below
remain separate evidence; no API, authorization or retention changes are introduced.

## Refresh layout and mobile result entry

29 November 2026. Matched Chromium 156 captures at 320 × 480, coarse input,
using the real Files components and production CSS with one synthetic upload.
Before: development `4f78140`. After: development `1dd1be5` plus the Files layout
change in this revision, website build `s_bSIfHK7b2_r7VzDfbxv`. The intervening
upstream update changes release versions only; the compared Files inputs match.

The title, refresh action and full-width feedback have separate layout areas.
The first file begins at y424 rather than y534 on this phone viewport. Search
and the results section retain accessible labels without repeated visible headings.
The 44px-high refresh target, retained row and expanded locations remain in place
through pending, failure, retry and recovery; paused offline reads show a connection
message, and repeated refresh activation is ignored without dropping keyboard focus.

| Before · default                                                                              | After · default                                                                  | Before · failed refresh                                                                                 | After · failed refresh                                                                                    |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| ![Files controls push the first upload below the short phone screen](recovery-before-320.png) | ![Compact Files controls reveal the first upload sooner](recovery-after-320.png) | ![Failed refresh compresses the title and overlaps the refresh action](recovery-failure-before-320.png) | ![Failure feedback stays below a stable title and focused refresh action](recovery-failure-after-320.png) |

The same focused geometry/recovery checks run at 1440 × 900, 768 × 700,
390 × 700 and 320 × 480 in Chromium and WebKit from the matching Playwright
1.64.1 container. Scoped automated accessibility scans report no violations.
These are synthetic component/browser checks, not live storage, authorization,
actual Safari-device, physical-input or screen-reader acceptance. No API, quotas,
retention or paging contracts change. The earlier service-backed evidence below
remains historical and is not presented as re-run for this layout change.

## Earlier service-backed refinement

Refined file ledger: compact expandable storage, global sorting, location-aware
search, filter disclosure/active chips and notebook paths. Earlier desktop and
mobile captures below use synthetic identities/documents only, real API/PostgreSQL,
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
