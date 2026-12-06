# Explainable connections

Reviewed captures use the isolated dashboard fixture, production CSS and synthetic
notes/notebooks. They contain no production account data.

## Mobile comparison

![Both notes expanded inside the Linked notes panel at 390×844](linked-comparison-phone.webp)

Google Chrome 158 touch emulation, source `fac0f63`, production CSS build
`_f7RaQwDpbcj77kPEn67z`. From the note drawer, selecting a connection and
choosing **Compare notes** kept two dialogs open: the drawer and Linked notes.
**Hide comparison** returned to the comparison control; **Back** restored the
selected connection. This checks the rendered touch layout, not a physical phone.

[Review actions above the notes, 320×900](comparison-actions-phone.webp)
shows the expanded comparison with **Hide comparison** and **Dismiss suggestion**
still together. Chrome dashboard fixture, synthetic notes, source `adf75d1`,
production CSS build `G5VtIF4EhZ5T5zSnAs0LC`. At 390×844 the underlying note
drawer kept its bounds when the sheet opened; closing it returned focus to
**Linked notes**.

## Note toolbar

Chromium dashboard fixture, production website CSS at `f64a9cc`, synthetic
notes. The [full-page editor](note-toolbar-page.webp) and [note drawer](note-toolbar-drawer.webp)
(both 1440 × 900) show **Linked notes** in the note header, separate from
formatting. The [390 × 844 drawer](note-toolbar-phone.webp) shows the same
action beside **Device** while reading. The [320 × 900 connection view](linked-detail-phone.webp) shows
the Back and Close controls with supporting excerpts expanded. The fixture
checks keyboard focus, comparison and returning to the editor.

## List / Graph switch

Captured in Chromium from the List / Graph change based on `c8de2701`, using
the dashboard fixture with CSS from `pnpm build:website`. The “Website redesign”
notebook contains two synthetic notes linked by one related connection.

- [Notes list, 1440×900](graph-switch-list-1440.webp) and
  [Graph, 1440×900](graph-switch-graph-1440.webp): the switch shows the active view
  beside **More**, without moving the filters. Graph retains keyboard focus.
- [Graph, 320×900](graph-switch-graph-320.webp): the switch keeps its text labels
  beside **More** without horizontal overflow.
- [Notebook graph, 390×844](graph-switch-notebook-390.webp): the same switch sits
  beside the scoped note count.

These captures show fixture behavior; they do not qualify a live account,
physical touch or a screen reader.

## Connection inspector evidence

[Refreshed notebook selection (1280×720)](refreshed-notebook-selection.png)
shows a notebook renamed while its graph panel is open. The node, sidebar and
panel agree after the ordinary catalog refresh. Chromium dashboard fixture,
synthetic data, production CSS from `3001fd90` with the selection fix; no live account.

- [Linked notes, desktop](note-connections-desktop.png): compact rows with a short
  reason and quiet category; each row opens the shared inspector.
- [Connection, desktop](note-connection-desktop.png): centered summary with source
  details collapsed, endpoint links and secondary Compare/Dismiss actions.
- [Note evidence, desktop](note-evidence-desktop.png): on-demand current excerpts
  from both notes, without visible revision numbers.
- [Note evidence, 320px](note-evidence-mobile.png): stacked quotations and reachable
  review actions, with no horizontal overflow.
- [Notebook graph](notebook-graph.png): separate Notes/Notebooks levels, keyboard
  focusable edges, quiet lines and an optional connection list.
- [Notebook evidence](notebook-evidence.png): partial coverage is flagged in the
  summary; the supporting-notes disclosure groups sources and coverage (8 of 40
  and 3 of 3) by notebook.

All 78 Chromium scenarios pass. Three focused iPhone/WebKit scenarios also pass:
evidence disclosure/comparison/focus and dismissal/Undo; notebook context and graph;
and failed processing recovery, pagination and stale review/comparison rejection.
Automated WCAG A/AA checks pass for the evidence inspector. Reproduction commands are in
[testing](../../../development/testing.md).
