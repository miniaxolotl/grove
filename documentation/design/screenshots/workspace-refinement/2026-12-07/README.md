# Notebook, settings and Ask states

The links open full-resolution screenshots. Each sequence uses the same synthetic records while a request is held, fails, and is retried through the interface.

| Surface | Before | After |
| --- | --- | --- |
| Notebook header | [Phone](notebook-before.webp) | [Phone](notebook-after.webp) · [Two notes](notebook-ready.webp) · [Long title at 320 px](notebook-long-title.webp) |
| People & access | [Phone](directory-before.webp) | [Phone](directory-after.webp) · [Desktop](directory-desktop.webp) |
| Private note outline | [Heading squeezed between full-width buttons](outline-before.webp) | [Heading and search with room for text](outline-ready.webp) |

## Notebooks and outlines

| Feature | Loading or in progress | Success | Failure, empty or alternate state |
| --- | --- | --- | --- |
| Notebook list and search | [Opening](notebook-loading.webp) | [Loaded](notebook-ready.webp) · [Options open](notebook-options.webp) | [Read failed](notebook-error.webp) · [No matching notes](notebook-empty.webp) |
| Select notes | [More notes available](notebook-partial.webp) | [One selected](notebook-some-selected.webp) · [All selected](notebook-selected.webp) | [First 50 selected](notebook-limit.webp) |
| Bulk archive | [Updating](bulk-busy.webp) | [Undo restored the archived note](bulk-restored.webp) | [Partial failure identifies the note that changed](bulk-partial-error.webp) |
| Arrange notes | [Loading order](arrange-loading.webp) | [Move confirmed, Undo available](arrange-ready.webp) | [Read failed](arrange-error.webp) · [Move unconfirmed, retry available](arrange-unconfirmed.webp) |
| Topic filter | Uses tags from the loaded notes | [Suggestions](filter-ready.webp) | [No matching tag](filter-empty.webp) |
| Graph | [Opening](graph-loading.webp) · [Loading another page](graph-page-loading.webp) | [Loaded](graph-ready.webp) · [Page appended](graph-page-ready.webp) | [Initial read failed](graph-error.webp) · [Page failed; existing graph retained](graph-page-error.webp) |
| Graph connections | [Notes visible while edges load](edges-loading.webp) | [Connection list after retry](edges-ready.webp) | [Connections unavailable](edges-error.webp) |
| Private outline | [Opening the note](outline-note-loading.webp) | [Headings](outline-ready.webp) · [Section link copied](outline-copied.webp) | [Note unavailable](outline-note-error.webp) · [No headings](outline-empty.webp) · [No match](outline-no-match.webp) · [Manual link when copying fails](outline-copy-error.webp) |
| Shared reader | [Opening another note](public-loading.webp) | [Readable note](public-ready.webp) · [Single-section outline](../outline-1440.png) | [Missing section](public-section-missing.webp) · [Revoked link](public-denied.webp) |

Selection, filtering the outline and opening the options menu are local interactions. Checking a note leaves the rows in place. Returning from a bulk dialog restores focus; following a section with Enter focuses its heading.

## People, connections and preferences

| Feature | Loading or saving | Success | Failure or empty state |
| --- | --- | --- | --- |
| People & access | [Loading accounts](directory-loading.webp) | [Account found](directory-ready.webp) | [Directory unavailable](directory-error.webp) · [No matching account](directory-empty.webp) · [Access denied](directory-denied.webp) |
| Manage account | [Loading account](inspector-loading.webp) | [Access controls after retry](inspector-ready.webp) | [Account unavailable](inspector-error.webp) |
| Recent changes | [Loading history](audit-loading.webp) | [Three recent changes](audit-ready.webp) · [Earlier entries expanded](audit-expanded.webp) | [History unavailable](audit-error.webp) · [No changes yet](directory-ready.webp) |
| Connections | [Loading connections](connections-loading.webp) | [Agent setup](connections-setup.webp) | [Read failed](connections-error.webp) · [No connections yet; setup methods available](connections-ready.webp) |
| AI & search | [Checking availability](ai-loading.webp) · [Saving](ai-save-saving.webp) | [Search available](ai-ready.webp) · [Preferences saved](ai-save-ready.webp) | [Availability unknown](ai-error.webp) · [Save unconfirmed; edits retained](ai-save-error.webp) |
| Writing | [Enhanced setting disabled while consent loads](writing-loading.webp) | [Enhanced settings available](writing-ready.webp) · [Dictionary entry added locally](dictionary-ready.webp) | [Consent unavailable](writing-error.webp) · [Duplicate word](dictionary-error.webp) |

## Files, imports and Ask

| Feature | Loading or in progress | Success | Failure or recovery |
| --- | --- | --- | --- |
| Files & storage | [Loading uploads](files-loading.webp) | [Expanded file and original download](files-ready.webp) | [First read failed](files-error.webp) · [Refresh failed with cached rows](files-stale.webp) · [Offline](files-offline.webp) |
| File locations | [Refreshing locations](locations-loading.webp) | [Locations available](locations-ready.webp) | [Location refresh failed](locations-error.webp) · [Waiting for a connection](locations-offline.webp) |
| File preview | [Loading](preview-loading.webp) · [Not ready yet](preview-pending.webp) | [Image preview and original download](preview-ready.webp) | [Read failed](preview-error.webp) · [No preview available](preview-unavailable.webp) |
| Import notes | [Queued](import-queued.webp) · [Running](import-running.webp) | [Import complete](import-ready.webp) | [Interrupted job; imported notes retained](import-error.webp) |
| Ask composer | [Opening conversation](ask-loading.webp) | [Conversation loaded](ask-ready.webp) · [Starter questions](starter-ready.webp) · [Focused, unsent draft](starter-draft.webp) | [Conversation unavailable](ask-error.webp) |
| Ask controls | [Saving tool choices](tools-saving.webp) | [Add menu](../ask-390.png) · [Answer effort](../ask-effort-390.png) · [Tools saved](tools-ready.webp) | [Tool save unconfirmed](tools-error.webp) |
| Ask attachments | [Uploading](upload-loading.webp) | [Attachment ready after retry](upload-ready.webp) · [Cited passage and original download](source-ready.webp) | [Upload unconfirmed; Retry and Discard available](upload-error.webp) |
| Ask replies | [Queued](reply-queued.webp) · [Preparing](reply-pending.webp) | [Completed](reply-ready.webp) · [Stopped](reply-stopped.webp) | [Status unavailable](reply-error.webp) · [Stop unconfirmed](reply-uncertain.webp) |

The original-download check compares the downloaded bytes with the synthetic preview asset. Starter questions and effort choices update the draft locally. A failed status check or interrupted upload can be retried without sending the question twice.

## Capture details

7 December 2026. Playwright Chromium rendered the dashboard components with production CSS and the public reader through the website fixture. Most state captures use a 390 px viewport; selected notebook controls use 320 px, saved AI preferences use 1200 px, and the public reader also uses desktop widths. Dialog and panel captures are cropped to the relevant element. The phone comparisons use the same viewport and records before and after the changes. All people, notes, files and service outcomes are fixtures.

Source: `b43b083`, website build `e-CGhX69qXp3wDKdSkhCf`. The before captures use `7f985c3`.
