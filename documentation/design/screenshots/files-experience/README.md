# Files experience refinement

## File previews

Polished source `8cf7a78d`, including development `9a474b51`. Production CSS
build `n-fpX8szARxQJDc1A8mvW`, Chromium `156.0.8078.4` and supported-container
WebKit `27.2`. Expand a file and choose the **Preview** eye icon; closing restores its trigger
focus and list position. The viewer reuses Grove's dialog, controls and audio
player rather than introducing a separate theme or external document service.
Refresh/download share the filename header, status uses one stable line, and
page/zoom controls fit one row on a short phone. The content has one subdued
surface rather than nested borders or separate action/feedback bands. Download
appears only when an authorized original is available.

| PDF, 390×844                                                         | Image, 390×844                                                 | Recording, 320×844                                                            | Document text, 320×844                                         |
| -------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------- |
| ![Retained PDF with page controls and page text](pdf-viewer-390.png) | ![Authenticated image with shared zoom](image-preview-390.png) | ![Original recording with Grove playback controls](recording-preview-320.png) | ![Bounded prepared-document excerpt](document-preview-320.png) |

| PDF, 1440×900                                                      | Long filename, 320×480                                                                  | Safe-area fixture, 768×390                                                          |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| ![PDF rendered within Grove's desktop dialog](pdf-viewer-1440.png) | ![Long filename with reachable controls on a short phone](pdf-viewer-long-name-320.png) | ![Landscape dialog within synthetic safe-area bounds](pdf-viewer-safe-area-768.png) |

Fixtures use a tiny real two-page PDF, synthetic 640×400 PNG and generated WAV,
never customer files. Retained PDFs render the current page with navigation,
fit-width/percentage zoom and bounded escaped page text; images share zoom.
Other documents retain their prepared-text excerpt. Recordings use the existing
player's play/pause, seeking, mute and speed controls, without autoplay.
The first row uses service-backed Chromium captures; desktop/long-filename PDF
captures use scoped HTTP fixtures, and landscape uses supported-container WebKit.

Original reads reauthorize through private routes. Refresh hides revoked content;
closing aborts reads, cancels renders and releases workers/canvases/playback. A
blocked or failed PDF worker shows recovery instead of parsing on the UI thread.
Offline reads wait and resume on reconnect while ignoring repeat activation.
The dialog keeps actions outside the content scroll area; long titles retain
their full accessible name. The landscape fixture overrides side/top/bottom
insets to 47/24/34px, not a physical-device notch measurement.
Prepared text has a named keyboard-scroll target and visible focus. Viewer
warnings and page text remain 14px despite surrounding Files-list typography.

PDF embedded images above the shared 24-megapixel limit may be omitted; the viewer
shows this limitation and the original download remains authoritative. Page text
is a bounded fallback, not OCR or a selectable page overlay. Scripts, interactive
forms and annotation navigation are not activated; video uploads are not added.

Four-width Chromium/WebKit probes cover rendering, page navigation/text/zoom,
worker failure/retry, offline recovery, privacy revocation and focus. Real
API/parser/worker/private-store journeys cover PDF/image/audio at 1440/390/320px,
including image-frame stability, Page Down/Page Up text scrolling and source removal. These do not qualify live
accounts, physical input, native Safari devices, virtual keyboards or screen
readers. Earlier layout captures below remain historical evidence.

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
