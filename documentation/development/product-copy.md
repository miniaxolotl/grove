# Product copy

Write for the person using Grove, not the infrastructure running it. Ordinary
workspace, sign-in, marketing and recovery copy describes features and next steps.
Do not name backend companies, model names, hosting platforms or internal jobs.

## Messages and feedback

Show, don’t tell. People should see only what they need to understand the current
state and decide what to do next. Apply this to toasts, alerts, status text,
dialogs, settings, labels and other user-facing feedback.

Remove text that repeats the heading, control or result before rewriting it.
Do not add a tooltip, disclosure or permanent helper sentence to keep unnecessary
prose. An explanatory body may be absent; decide from the state and context,
never by comparing displayed strings.

- Use everyday words and direct sentences. Prefer **device copy** to
  **checkpoint** and **Try again** to a technical recovery explanation.
- Keep a toast or status to a short phrase or one short sentence. Add a second
  sentence only when it provides an essential next step. Do not turn a toast into
  instructions, a privacy policy or a system diagnosis.
- Show one useful next action. Name the action on its button; avoid repeating
  instructions already clear from the nearby control.
- Keep optional detail behind a labelled disclosure, such as **Device** or
  **Privacy and limits**, or in help/operator documentation. Do not add a permanent
  explanation when the control or state can show the meaning.
- Stay truthful when simplifying. **Save not confirmed** is not **Saved** or
  **Save failed** when the result is unknown. Accepted or queued work is not
  completed work.
- Keep essential consent, deletion consequences, privacy limits and safety
  warnings visible where the person makes the decision. Simpler must not mean
  misleading or incomplete.
- Review the rendered message at desktop, 390px and 320px. Shorten the words
  before shrinking text or truncating an important status. Keep feedback in its
  reserved space without moving content, focus or controls.

| Avoid                                                                                          | Prefer                                         |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Remote persistence outcome undetermined.                                                       | Save not confirmed. Retry or export your text. |
| A device checkpoint is separate from a server save. Recent typing may not be checkpointed yet. | Device copy only. Recent edits may be missing. |
| Saved copy · refresh failed                                                                    | Refresh failed. Showing earlier results.       |

## Terms and states

| Prefer                           | Keep distinct                                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Note / notebook                  | Public API names and user-authored names stay unchanged.                                                   |
| Related notes                    | Connected apps and agents grant access; they are not related notes.                                        |
| Basic checks / enhanced checks   | Basic checks stay on the device; enhanced checks send text with consent.                                   |
| Web app                          | An origin is not proof of authorship; web edits do not replace a note's source.                            |
| Filter by tag / clear tag filter | Filtering does not add or remove tags on a note. Include the selected value in the removal control's name. |
| Remove / delete                  | Removing access is not erasing retained originals; deletion has no ordinary restore.                       |

| State                 | Meaning and useful action                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| Queued / working      | Accepted is not complete. Use the persisted state; offer cancellation only when supported.                   |
| Saved                 | Confirmed save, not initial settings or a discarded draft. Newer edits can still be unsaved.                 |
| Failed                | Known failure. Offer the actual repair, not a universal retry.                                               |
| Not confirmed         | Outcome unknown. Keep the draft and operation identity; offer status/reconciliation or safe recovery.        |
| Off / unavailable     | A saved opt-out differs from unavailable capability. Do not infer either from the other.                     |
| Expired               | The output is no longer available. Offer preparation again only where supported.                             |
| Refresh failed        | Retained results are earlier data, not freshly confirmed. Keep useful authorized content and a scoped retry. |
| Limit reached         | Show the authoritative allowance and reset information where available, without inventing units or dates.    |
| Unchanged / discarded | Neutral, not a save receipt. A failed connection test is not a failed settings save.                         |
| Check status / update | Reading status does not request new work. Keep the two actions distinct.                                     |

## Accessible labels and verification

Keep visible words in the accessible name. Short controls still need their target,
replacement, count or selected filter value when repeated. Keep essential warnings
visible, not hover-only; verify keyboard use and live feedback at narrow widths.

Presentation labels never identify behavior. Reuse canonical domain values; add
missing semantic string enums under `@lib/shared`, with separate labels, exhaustive
maps and validation from the same values. Preserve serialized values and user names.
Test changed-label fixtures against the actual effect, and check touched consumers
for sentence comparisons, prefixes, regexes or label-derived IDs used for routing.
Normal visible-label search and user-input validation remain valid.

Exercise safe known/unknown errors and contextual recovery through the real
presentation boundary. Source guards supplement behavior tests, not replace them.
Keep checks scoped to ordinary UI: legal attribution, operator configuration,
quoted content and user-authored text are not a blanket jargon ban.

## Feature and privacy language

- Name the feature and match its control: **Read aloud**, **Recording
  transcription**, **AI preferences**, **Transcribe** and **Prepare audio**.
- Explain what a feature does, when it runs and what the person can review.
  Keep speech preferences independent and generation explicit. New accounts start
  with transcription off and Read aloud on; existing choices stay unchanged.
  Preparing audio uses saved note
  text; transcription processes a recording only after **Transcribe**. Neither
  opening the controls nor enabling a preference starts that work.
- Use availability language, not configuration diagnoses: “Read aloud is currently
  unavailable.” Do not tell an ordinary user to configure an installation/server.
- Use nature names for voice choices: **Reed · Basic**, **Willow**, **Cedar**,
  **Brook**. Basic is not a pricing tier. Keep ordinary playback compact, with the
  applied voice identified once. **Read aloud options** → **Change voice** opens
  **Choose a voice**; descriptions and sample previews belong in that dialog.
  Use labelled play/pause icons for previews and a quiet selected-row highlight.
  Browsing and samples do not apply the choice; **Use voice** confirms it.
  **Prepare audio** and Play remain separate actions. Samples use fixed example
  text. Settings shows **Reading voice** / current name / **Change** only while
  Read aloud is on; confirmation changes its draft until **Save preferences**.
  Explain failed preference saves beside the player without replacing its local voice.
- Keep privacy information meaningful. Describe external recipient categories,
  the information sent, controls, retention and the limits of cancellation. Do not
  imply local-only processing or that disabling a feature recalls transmitted data.
- Keep necessary names in operator/self-host instructions and editable service
  configuration. Preserve user-chosen connected-account identities, agent names
  needed to install integrations, and attribution/links for external sources.
  Required legal attribution must remain accurate.

## Examples

| Avoid                                                      | Prefer                                            |
| ---------------------------------------------------------- | ------------------------------------------------- |
| Request synthesis using the configured inference provider. | Read aloud sends saved text for voice generation. |
| Speech isn’t configured for this installation.             | Recording transcription is currently unavailable. |
| Public sharing is not configured on this server.           | Public sharing is currently unavailable.          |
| Sign-in is awaiting authentication-provider configuration. | Sign-in is unavailable. Please try again later.   |

Inline settings links stay underlined so colour is not their only distinguishing
feature. Review wrapping, navigation and accessibility at desktop, 390px and 320px.
Use synthetic notes/recordings for captures, never personal content.

The [reviewed copy gallery](../design/screenshots/product-copy/README.md) records
the affected preferences, availability and speech surfaces. Technical speech
processing details remain in the [operator contract](../speech.md#provider-and-privacy-contract).
