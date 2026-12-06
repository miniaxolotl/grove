# Notebook controls and linked notes

December 6, 2026. These cropped Chrome captures use the workspace-control-polish
worktree based on `08a5b0f`, the real dashboard components, production CSS, and
synthetic notes. Widths refer to the viewport in CSS pixels. Narrow layouts use
touch emulation.

| Filters, 390px | Parent picker, 1440px | Linked notes after retry, 320px |
| --- | --- | --- |
| ![Common fields and a single More filters disclosure](filters-390.png) | ![Parent picker with one search outline and a selected top-level option](picker-1440.png) | ![A recovered result with a title, relationship and explanation](ready-320.png) |

The walkthrough covered typing and applying a topic, an unmatched parent search,
returning to the draft, and opening Linked notes through a delayed read and a
failed then successful retry. The close control stayed at the same coordinates
through loading and results at all three widths. These fixtures do not establish
physical-device, live-account, or production acceptance.

![Dragging Field note 2 inside Arrange notes at 390px](touch-drag-390.png)

In the 390px touch fixture, tapping the handle opened the placement menu.
Panning from the title scrolled without an order write. Holding the handle
and dropping before the first note submitted a single scoped move.

| Organize notebooks, 390px | No matching notebooks, 320px |
| --- | --- |
| ![The selected notebook opens its own Move to and Move out actions](organizer-placement-390.png) | ![One empty-search message and a clear button in the field](organizer-empty-320.png) |

The organizer walkthrough moved a nested notebook to a specific position at the
top level, then undid the move. Filtering out a selected notebook removed its
placement actions. Clearing the query by keyboard restored focus to the field.
