import assert from "node:assert/strict";
import { test } from "node:test";
import * as core from "../../lib/shared/src/writing-core.ts";
import { checker } from "./fixtures/harper-checker.ts";
import { createServer } from "node:http";
import { once } from "node:events";
import { languageTool } from "../../packages/api/src/proofing.ts";

test("bundled brands recognize exact bounded forms, not arbitrary substrings or casing", () => {
  const recognizes = core.isBundledWritingWord;
  for (const word of [
    "GitHub",
    "ChatGPT",
    "OpenAI",
    "PostgreSQL",
    "Figma",
    "Shopify",
    "GitHub's",
    "GitHub’s",
  ])
    assert.equal(recognizes(word, 0, word.length, "en-US"), true, word);
  for (const word of [
    "Github",
    "GithHub",
    "OpenAl",
    "GitHubs",
    "Meta",
    "Target",
    "Apple",
    "github",
    "Figmaa",
  ])
    assert.equal(recognizes(word, 0, word.length, "en-US"), false, word);
  assert.equal(recognizes("GitHub's", 0, 8, "fr-CA"), false);
  for (const text of [
    "MyGitHub",
    "GitHub2",
    "_GitHub",
    "GitHub-like",
    "GitHub’ss",
    "𐐀GitHub",
    "GitHub𐐀",
  ]) {
    const from = text.indexOf("GitHub");
    assert.equal(recognizes(text, from, from + 6, "en-US"), false, text);
  }
  assert.equal(recognizes("Use (GitHub).", 5, 11, "en-US"), true);
  assert.equal(recognizes("GitHub,then", 0, 6, "en-US"), true);
  assert.equal(recognizes("L’Excalidraw", 2, 12, "fr-CA"), true);
  assert.equal(recognizes("mal’Excalidraw", 4, 14, "fr-CA"), false);
  assert.equal(recognizes("L’Excalidraw", 2, 12, "en-US"), false);
});

test("canonical brand spelling does not hide nearby spelling or grammar errors", async () => {
  const text =
    "Excalidraw and Canva use ClickUp and PostgreSQL with teh notes.";
  const result = await checker.check(
    text,
    core.writingSettingsSchema.parse({}),
  );
  assert.deepEqual(
    result.issues.map((issue) => issue.original),
    ["teh"],
  );
  const grammar = await checker.check(
    "We is ready to use GitHub.",
    core.writingSettingsSchema.parse({}),
  );
  assert.ok(grammar.issues.some((issue) => issue.rule !== "spelling"));
});

test("enhanced spelling uses the same exact brand policy without suppressing grammar", async () => {
  const text = "Use Excalidraw when your ready.";
  const brandFrom = text.indexOf("Excalidraw");
  const grammarFrom = text.indexOf("your");
  const server = createServer((request, response) => {
    request.resume();
    request.on("end", () =>
      response.writeHead(200, { "content-type": "application/json" }).end(
        JSON.stringify({
          matches: [
            {
              rule: { id: "MORFOLOGIK_RULE_EN_US" },
              offset: brandFrom,
              length: 10,
              replacements: [{ value: "Excluded" }],
            },
            {
              rule: { id: "YOUR_YOU_2" },
              offset: grammarFrom,
              length: 4,
              replacements: [{ value: "you're" }],
            },
          ],
        }),
      ),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const defaults = core.writingSettingsSchema.parse({});
    const result = await languageTool(`http://127.0.0.1:${address.port}`)(
      { text, revision: 1, rules: { ...defaults.rules, spelling: true } },
      new AbortController().signal,
    );
    assert.deepEqual(
      result.issues.map((issue) => issue.original),
      ["your"],
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
