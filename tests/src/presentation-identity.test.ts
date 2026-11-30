import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as shared from "@lib/shared";

test("preference group behavior is independent of its displayed title", () => {
  assert.ok(
    shared.AiPreferenceGroup,
    "shared preference group identity exists",
  );
  const { AiPreferenceGroup: Group, preferenceGroupBehavior: behavior } =
    shared;
  for (const title of ["Speech", "Read aloud", "Narration", "Voice settings"]) {
    const group = { id: Group.Speech, title };
    assert.equal(behavior[group.id].voicePreference, true);
    assert.equal(behavior[group.id].initiallyOpen, false);
  }
  assert.equal(behavior[Group.Ask].initiallyOpen, true);
  assert.equal(behavior[Group.Agents].permissionHelp, true);
  assert.deepEqual(Object.keys(behavior).sort(), Object.values(Group).sort());
});

test("speech kinds keep their public wire values without requiring a display label", () => {
  assert.ok(shared.SpeechKind, "shared speech kind identity exists");
  assert.deepEqual(Object.values(shared.SpeechKind), [
    "transcription",
    "readAloud",
  ]);
});

test("reader commands validate identities rather than treating unknown labels as outline", () => {
  assert.ok(shared.ReaderCommand, "shared reader command identity exists");
  const { ReaderCommand: Command, readerCommandSchema: schema } = shared;
  for (const id of Object.values(Command)) {
    for (const label of ["Find a note", "Different wording", "On this page"]) {
      assert.equal(schema.parse({ id, label }.id), id);
    }
  }
  for (const unknown of ["Find a note", "Keyboard shortcuts", "other", null])
    assert.equal(schema.safeParse(unknown).success, false);
});

test("formatting grouping follows stable actions when labels change", () => {
  assert.ok(shared.EditorFormat, "shared formatting action identity exists");
  const { EditorFormat: Format, editorFormatting: formatting } = shared;
  for (const label of ["Bold", "Strong", "Gras"]) {
    const action = { id: Format.Bold, label };
    assert.deepEqual(formatting[action.id], {
      marker: "**",
      startsGroup: true,
    });
  }
  assert.equal(formatting[Format.Italic].startsGroup, false);
  assert.equal(formatting[Format.Code].marker, "`");
  assert.deepEqual(
    Object.keys(formatting).sort(),
    Object.values(Format).sort(),
  );
});

test("paused search resumes independently of its status sentence", () => {
  assert.ok(shared.PanelSearchPhase, "shared panel search phase exists");
  const { PanelSearchPhase: Phase, resumePanelSearch } = shared;
  for (const status of ["Search paused", "Paused", "Earlier results", ""]) {
    const state = { phase: Phase.Paused, status };
    assert.equal(resumePanelSearch(state.phase), true);
  }
  for (const phase of Object.values(Phase))
    assert.equal(resumePanelSearch(phase), phase === Phase.Paused);
});

test("writing hides only semantic sign-in notices, not errors with similar wording", () => {
  assert.ok(shared.PanelNoticeKind, "shared panel notice kind exists");
  const { PanelNoticeKind: Kind, panelNoticeVisible } = shared;
  for (const message of [
    "Sign in again",
    "Connect Grove",
    "Authorization needed",
  ]) {
    const notice = { kind: Kind.SignIn, message };
    assert.equal(panelNoticeVisible(notice.kind, true, false), false);
    assert.equal(panelNoticeVisible(notice.kind, false, false), true);
    assert.equal(panelNoticeVisible(notice.kind, true, true), true);
  }
  assert.equal(panelNoticeVisible(Kind.Message, true, false), true);
});

// Supplement behavioral contracts with narrow guards at their actual consumers.
// Label-based searching of notebook/command names is intentionally not prohibited.
for (const [path, dependency] of [
  [
    "packages/browser-extension/src/panel.ts",
    /status\.startsWith\("Search paused"\)/,
  ],
  ["packages/browser-extension/src/panel.ts", /\/\^Sign in\//],
  [
    "packages/website/src/components/dashboard/speech-controls.tsx",
    /label === "Transcribe"/,
  ],
  [
    "packages/website/src/components/dashboard/ai-preferences.tsx",
    /(?:title|group\.title) [!=]== "/,
  ],
  [
    "packages/website/src/components/sharing/reader-palette.tsx",
    /command\.label ===/,
  ],
  [
    "packages/website/src/components/dashboard/note-context-menu.tsx",
    /label === "Bold"/,
  ],
] as const) {
  test(`consumer does not route through display text: ${path} (${dependency.source})`, () => {
    const source = readFileSync(
      new URL(`../../${path}`, import.meta.url),
      "utf8",
    );
    assert.equal(
      dependency.test(source),
      false,
      `${path} uses a display label for behavior`,
    );
  });
}
