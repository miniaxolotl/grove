import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { transformSync } from "esbuild";
import * as shared from "@lib/shared";
import { preferencesFor } from "@lib/shared/preferences";

const require = createRequire(
  new URL("../../packages/website/package.json", import.meta.url),
);
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const source = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

// Run the actual consumer declarations, not a duplicate of their dispatch logic.
// Omit unrelated framework bootstrap/imports; dependencies and controller props
// are supplied explicitly. Label variants change presentation literals only.
function extract(path: string, match: (node: ts.Node) => boolean) {
  const text = source(path);
  const ast = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: string[] = [];
  function visit(node: ts.Node) {
    if (match(node)) found.push(node.getText(ast));
    else ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(found.length, `consumer declaration exists in ${path}`);
  return found.join("\n").replace(/^export /gm, "");
}
const named =
  (...names: string[]) =>
  (node: ts.Node) =>
    ts.isFunctionDeclaration(node) &&
    !!node.name &&
    names.includes(node.name.text);
function consumer<Result = unknown>(
  code: string,
  name: string,
  dependencies: Record<string, unknown>,
) {
  const scope = { ...dependencies, React, effect: undefined as unknown };
  runInNewContext(
    transformSync(`${code}\nglobalThis.effect = ${name};`, {
      loader: "tsx",
      jsx: "transform",
      format: "cjs",
    }).code,
    scope,
  );
  return scope.effect as (...args: unknown[]) => Result;
}

test("the panel reconnect consumer resumes a paused search with alternate status text", async () => {
  const code = extract(
    "packages/browser-extension/src/panel.ts",
    named("connectView"),
  );
  for (const status of [
    "Search paused",
    "Reconnect to continue",
    "Recherche suspendue",
    "",
  ]) {
    let resumed = 0;
    const connect = consumer(code, "connectView", {
      writingPreferences: null,
      rpc: async () => ({}),
      paintWriting() {},
      refresh: async () => {},
      resultState: { phase: shared.PanelSearchPhase.Paused, status },
      resumePanelSearch: shared.resumePanelSearch,
      scheduleSearch(force: boolean) {
        assert.equal(force, true);
        resumed++;
      },
    });
    await connect();
    assert.equal(resumed, 1);
  }
});

test("the panel notice consumer hides by kind, never by the sentence prefix", () => {
  const code = extract(
    "packages/browser-extension/src/panel.ts",
    named("notice"),
  );
  const nodes = {
    notice: { textContent: "" },
    "notice-area": { hidden: false },
  };
  const notice = consumer(code, "notice", {
    currentNoticeKind: shared.PanelNoticeKind.Message,
    PanelNoticeKind: shared.PanelNoticeKind,
    panelNoticeVisible: shared.panelNoticeVisible,
    view: "writing",
    state: null,
    $: (id: keyof typeof nodes) => nodes[id],
  });
  for (const message of [
    "Connect Grove",
    "Authorization required",
    "Sign in again",
  ]) {
    notice(message, shared.PanelNoticeKind.SignIn);
    assert.equal(nodes["notice-area"].hidden, true);
  }
  notice("Sign in failed: check access", shared.PanelNoticeKind.Message);
  assert.equal(nodes["notice-area"].hidden, false);
});

test("the speech controls render and start the intended task with relabelled actions", () => {
  const code = extract(
    "packages/website/src/components/dashboard/speech-controls.tsx",
    named("JobControls"),
  );
  const controls = consumer<{
    props: { children: { props: { children: string; onClick: () => void } }[] };
  }>(code, "JobControls", {
    SpeechKind: shared.SpeechKind,
    active: (job: { status: string } | null) =>
      !!job && ["pending", "running"].includes(job.status),
  });
  for (const [kind, expected] of [
    [shared.SpeechKind.Transcription, "Transcribing…"],
    [shared.SpeechKind.ReadAloud, "Preparing audio…"],
  ]) {
    for (const label of [
      "Transcribe",
      "Prepare audio",
      "Listen",
      "Convert recording",
    ]) {
      const markup = renderToStaticMarkup(
        controls({
          kind,
          label,
          controller: { job: { status: "running" }, busy: false, error: "" },
        }),
      );
      assert.ok(markup.includes(expected));
      let started = 0;
      const tree = controls({
        kind,
        label,
        controller: {
          job: null,
          busy: false,
          error: "",
          start() {
            started++;
          },
        },
      });
      const start = tree.props.children[0];
      assert.equal(start.props.children, label);
      start.props.onClick();
      assert.equal(started, 1);
    }
  }
});

test("the preference consumer keeps group placement, voice control and permission help after relabelling", () => {
  const file = "packages/website/src/components/dashboard/ai-preferences.tsx";
  const declarations = extract(
    file,
    (node) =>
      (ts.isVariableStatement(node) &&
        node.declarationList.declarations.some(
          (d) => d.name.getText() === "groups",
        )) ||
      named("AiPreferences")(node),
  );
  const changed = declarations
    .replace('title: "Speech"', 'title: "Voices"')
    .replace('title: "Connected agents"', 'title: "Apps"')
    .replace('title: "Ask Grove"', 'title: "Answers"')
    .replace('title: "Related notes and notebooks"', 'title: "Related ideas"');
  assert.notEqual(changed, declarations);
  const preferences = consumer(changed, "AiPreferences", {
    Group: shared.AiPreferenceGroup,
    preferenceGroupBehavior: shared.preferenceGroupBehavior,
    PreferenceRow: consumer(
      extract(
        "packages/website/src/components/dashboard/ui/preference-row.tsx",
        named("PreferenceRow"),
      ),
      "PreferenceRow",
      { useId: React.useId },
    ),
    VoicePreference: () =>
      React.createElement("span", { "data-voice-control": "present" }),
    Link: ({
      children,
      ...props
    }: {
      children: unknown;
      [key: string]: unknown;
    }) => React.createElement("a", props, children),
  });
  const html = renderToStaticMarkup(
    preferences({
      value: { ...preferencesFor({}), readAloudVoiceId: "reed" },
      onChange() {},
    }),
  );
  assert.match(html, /<legend><h3>Answers<\/h3><\/legend>/);
  assert.match(html, /<legend><h3>Voices<\/h3><\/legend>/);
  assert.match(html, /data-voice-control="present"/);
  assert.match(html, /href="\/app\/settings\/connections"/);
  assert.match(html, /<legend><h3>Related ideas<\/h3><\/legend>/);
});

test("the reader consumer routes every relabelled command and rejects unknown identities", () => {
  const code = extract(
    "packages/website/src/components/sharing/reader-palette.tsx",
    named("open"),
  );
  for (const id of [
    ...Object.values(shared.ReaderCommand),
    "Find a note",
    "unknown",
  ]) {
    let closed = 0;
    const selection = { current: null as unknown };
    const open = consumer(code, "open", {
      mode: "commands",
      commands: [{ id, label: "A different command label" }],
      selection,
      readerCommandSchema: shared.readerCommandSchema,
      close() {
        closed++;
      },
    });
    open(0);
    const valid = Object.values(shared.ReaderCommand).includes(
      id as shared.ReaderCommand,
    );
    assert.equal(closed, valid ? 1 : 0);
    assert.equal(selection.current, valid ? id : null);
  }
});

test("the actual formatting menu preserves group boundaries and markers with alternate labels", () => {
  const code = extract(
    "packages/website/src/components/dashboard/note-context-menu.tsx",
    (node) =>
      ts.isForOfStatement(node) &&
      node.getText().includes('EditorFormat.Bold, "Bold"'),
  );
  const variant = code
    .replace('"Bold"', '"Gras"')
    .replace('"Italic"', '"Emphasis"');
  const actions: { label: string; separator: boolean; run: () => void }[] = [];
  const markers: string[] = [];
  consumer(`${variant}\nfunction result() { return actions; }`, "result", {
    actions,
    writable: true,
    EditorFormat: shared.EditorFormat,
    editorFormatting: shared.editorFormatting,
    Bold: () => null,
    Italic: () => null,
    Code: () => null,
    mutate: (run: (view: object) => void) => run({}),
    wrapSelection: (_view: object, marker: string) => markers.push(marker),
  });
  assert.equal(actions[0].label, "Gras");
  assert.equal(actions[0].separator, true);
  assert.equal(actions[1].separator, false);
  actions.forEach((action) => action.run());
  assert.deepEqual(markers, ["**", "_", "`"]);
});
