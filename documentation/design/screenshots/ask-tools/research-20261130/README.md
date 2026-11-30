# Ask experience research evidence

30 November 2026. Unchanged application source at
`a51c77e12d560e370189acaf16b91ff4dd834b35` (1.11.43), production website CSS build
`ywKtee3iBi8ghEXlAtNIY`; actual components with synthetic auth, routing and API
responses. Loopback-only Chromium; not live-model, production, real-router,
physical-device, soft-keyboard or WebKit acceptance. No application fix is shown.

The [review](../../../../development/ask-experience-review.md) separates confirmed
observations, proposals and remaining checks. Captures below are selected from a
33-capture replay at 1440×900, 768×700, 390×700 and 320×480; narrow contexts use
coarse-pointer emulation. Garden notes and replies are synthetic.

| Ready desktop                                 | Short-window reading                                | Selected-source composer                                    |
| --------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------- |
| ![Ready desktop conversation](ready-1440.png) | ![32px reading region at 320 by 480](ready-320.png) | ![Selected-source controls at 390 by 700](selected-390.png) |

| Duplicate failure                                                    | Pending after reopening                                                                | Narrow history                                                          |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![One timeout appears in the turn and global alert](failed-1440.png) | ![Pending reply shows retry rather than resumed observation](reopened-pending-390.png) | ![Conversation title competes with Current and Delete](history-320.png) |

## Measured observations

| Ready viewport | Conversation height | Conversation scroll height | Composer height |
| -------------- | ------------------- | -------------------------- | --------------- |
| 1440×900       | 528.5px             | 529px                      | 108px           |
| 768×700        | 263.5px             | 347px                      | 108px           |
| 390×700        | 265.5px             | 380px                      | 116px           |
| 320×480        | 32px                | 409px                      | 141px           |

The short-window composer begins at y381.5 and extends below the viewport.
Selected source + Markdown controls + five-line draft at 390px produces a 498px
composer and 32px reading region (empty-chat draft state, not a populated answer).
No horizontal overflow was measured in the four ready captures; that does not prove
the vertical reading budget is usable.

The recovery probe holds a synthetic turn response, records admission, stops the
client request, then opens the saved chat. First Reload makes zero additional GETs
(1→1). Full reload reads pending (2 GETs total); changing authoritative fixture state
to ready produces no additional read over 2.4s. In-window Reload again makes no
additional GET (2→2); full browser reload displays ready. This distinguishes cache
reconciliation and client observation from actual provider cancellation behavior.

Citation dismissal restores focus and keeps an unsent draft at all four widths.
Four empty-state axe checks in `main` have zero A/AA violations. One failure appears
twice in the timeout capture. A full reload clears the unsent draft. The replay’s 23
checks assert these expected observations, including defects, not fixed behavior.
Final replay has no page exceptions or blocked scenarios. Local execution scripts,
all captures and full measurements remain outside Git in the task’s workspace plan.
