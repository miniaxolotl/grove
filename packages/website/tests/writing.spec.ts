import { test, expect, type Page } from "@playwright/test";
import type { Memory } from "@lib/shared/contracts";
import AxeBuilder from "@axe-core/playwright";
import { writingHistoryKey } from "./fixtures/writing-shortcut";
import { fixture } from "./fixtures/workspace-fixture";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;

test("pausing writing assistance keeps saved child preferences and resumes them unchanged", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.route("**/api/grove/admin", (route) =>
    route.fulfill({ json: { success: true, data: { role: "member" } } }),
  );
  await page.goto(`${base}/app/settings`);
  const master = page.getByRole("checkbox", {
    name: "Writing assistance",
    exact: true,
  });
  const spelling = page.getByRole("checkbox", {
    name: "Spelling",
    exact: true,
  });
  const grammar = page.getByRole("checkbox", {
    name: "Basic grammar",
    exact: true,
  });
  await spelling.click();
  await expect(spelling).not.toBeChecked();
  await master.click();
  await expect(
    page.getByText("Checks paused. Your saved choices are kept.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(spelling).not.toBeChecked();
  await expect(grammar).toBeChecked();
  await expect(spelling).toBeDisabled();
  await expect(grammar).toBeDisabled();
  await master.click();
  await expect(master).toBeChecked();
  await expect(spelling).toBeEnabled();
  await expect(spelling).not.toBeChecked();
  await expect(grammar).toBeChecked();
  expect(
    state.calls.some(
      (call) =>
        call.body &&
        (call.path.startsWith("/proofing") ||
          call.path === "/account/settings"),
    ),
  ).toBe(false);
});

const draft: Memory = {
  id: "00000000-0000-4000-a000-000000000021",
  projectId: null,
  content:
    "This is the the test of teh checker with an hour and a university.\n\nAll of the words are here in order to test.",
  kind: "preference",
  autoKind: false,
  status: "active",
  version: 1,
  source: {
    agent: "opencode",
    session: "writing-fixture",
    verification: "Verified in the browser",
  },
  taskId: null,
  expiresAt: null,
  purgeAt: null,
  indexing: "ready",
  createdAt: "2026-11-07T10:00:00Z",
  updatedAt: "2026-11-07T10:00:00Z",
  enrichment: {
    title: "Writing check",
    status: "ready",
    tags: [],
    relationships: [],
    profiles: ["private-profile"],
  },
};

async function openDraft(page: Page, content = draft.content) {
  await fixture(page, [{ ...draft, content }]);
  await page.goto(`${base}/app/memories/${draft.id}?mode=edit`);
  await page
    .getByRole("textbox", { name: "What should stay with you?" })
    .waitFor();
  // The webapp advertises native proofing so the extension never double-binds.
  await expect(page.locator("html[data-grove-native-writing]")).toHaveCount(1);
}

test("a grammar double-click explains the repair; clicking the following space preserves the caret", async ({
  page,
}, info) => {
  await openDraft(page, "Despite of the rain, we left.");
  const mark = page
    .locator('[data-grove-writing="grammar"]')
    .filter({ hasText: "Despite of" })
    .first();
  await expect(mark).toBeVisible({ timeout: 30000 });
  const bounds = (await mark.boundingBox())!;
  await page.mouse.dblclick(bounds.x + 6, bounds.y + bounds.height / 2);
  const card = page.getByRole("dialog", {
    name: "Writing suggestion: Grammar",
  });
  await expect(
    card.getByText("Use “despite” without “of”, or use “in spite of”."),
  ).toBeVisible();
  await expect(
    card.getByRole("button", {
      name: "Replace “Despite of” with “In spite of”",
    }),
  ).toBeVisible();
  await card.screenshot({ path: info.outputPath("compact-grammar-card.png") });
  await page.mouse.click(
    bounds.x + bounds.width + 1,
    bounds.y + bounds.height / 2,
  );
  await expect(card).toHaveCount(0);
  await page.keyboard.type("!");
  await expect(page.locator(".cm-content")).toHaveText(
    "Despite of! the rain, we left.",
  );
});

test("triple-click and drag preserve native text selection without a correction card", async ({
  page,
}) => {
  const sentence = "Despite of the rain, we left.";
  await openDraft(page, sentence);
  const mark = page
    .locator("[data-writing-id]")
    .filter({ hasText: "Despite of" })
    .first();
  await expect(mark).toBeVisible({ timeout: 30000 });
  const box = (await mark.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.click(box.x + 8, y, { clickCount: 3 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString().trim()))
    .toBe(sentence);
  await page.keyboard.press("ArrowRight");
  await page.mouse.move(box.x + 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 17, y, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await page.evaluate(() => getSelection()?.toString())).toContain(
    "Despite of",
  );
});

test("a clean-word double-click sends only the chosen word after consent and replaces its occurrence", async ({
  page,
}, info) => {
  const availability = {
    available: true,
    authorized: true,
    consented: false,
    provider: "Fixture provider",
    policy: "fixture",
  };
  const sent: unknown[] = [];
  let id = "";
  let reads = 0;
  await openDraft(page, "Bright days and bright evenings.");
  await page.route("**/api/grove/word-choices/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/consent")) {
      if (req.method() === "POST")
        availability.consented = req.postDataJSON().accepted;
      return route.fulfill({ json: { data: availability } });
    }
    if (path.endsWith("/cancel"))
      return route.fulfill({ json: { data: { id, status: "cancelled" } } });
    if (req.method() === "POST") {
      sent.push(req.postDataJSON());
      id = req.postDataJSON().id;
      // The server accepted the operation, but the response didn't reach the editor.
      return route.abort("failed");
    }
    expect(path).toBe(`/api/grove/word-choices/requests/${id}`);
    reads++;
    if (reads === 1)
      return route.fulfill({
        json: {
          data: {
            id,
            tool: "synonyms",
            status: "uncertain",
            result: null,
            expiresAt: new Date(Date.now() + 60000).toISOString(),
          },
        },
      });
    return route.fulfill({
      json: {
        data: {
          id,
          tool: "synonyms",
          status: "completed",
          expiresAt: new Date(Date.now() + 60000).toISOString(),
          result: {
            tool: "synonyms",
            language: "en",
            original: "bright",
            alternatives: reads === 2 ? null : ["radiant", "luminous"],
          },
        },
      },
    });
  });
  const line = page.locator(".cm-line").first();
  const position = await line.evaluate((el) => {
    const range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const at = node.textContent!.indexOf("bright");
      if (at < 0) continue;
      range.setStart(node, at);
      range.setEnd(node, at + 6);
      const r = range.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    throw new Error("Selected occurrence missing");
  });
  await page.mouse.dblclick(position.x, position.y);
  const card = page.getByRole("dialog", { name: "Word choices for bright" });
  await card.getByRole("button", { name: "Synonyms", exact: true }).click();
  expect(sent).toEqual([]);
  await card.getByRole("button", { name: "Generate alternatives" }).click();
  await card.getByRole("button", { name: "Check status" }).click();
  await expect(card.getByRole("status")).toHaveText("Result not confirmed.");
  await card.getByRole("button", { name: "Check status" }).click();
  await expect(card.getByRole("status")).toHaveText("Request not confirmed.");
  await expect(line).toHaveText("Bright days and bright evenings.");
  await card.getByRole("button", { name: "Check status" }).click();
  await expect(
    card.getByRole("button", { name: "Replace “bright” with “radiant”" }),
  ).toBeVisible();
  await card.screenshot({ path: info.outputPath("compact-word-choices.png") });
  await card
    .getByRole("button", { name: "Replace “bright” with “radiant”" })
    .click();
  await expect(line).toHaveText("Bright days and radiant evenings.");
  expect(sent).toEqual([
    {
      id: expect.any(String),
      sessionId: expect.any(String),
      tool: "synonyms",
      language: "en",
      sentence: "bright",
    },
  ]);
  await page.locator(".cm-content").press(await writingHistoryKey(page));
  await expect(line).toHaveText("Bright days and bright evenings.");
});

test("keyboard word choices exclude Markdown code and discard results revoked before Apply", async ({
  page,
}) => {
  const text = "Keep `bright` and bright.";
  await openDraft(page, text);
  const content = page.locator(".cm-content");
  let id = "";
  const calls: string[] = [];
  await page.route("**/api/grove/word-choices/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    calls.push(`${req.method()} ${path}`);
    if (path.endsWith("/consent"))
      return route.fulfill({
        json: {
          data: {
            available: true,
            authorized: true,
            consented: true,
            provider: "Fixture",
            policy: "fixture",
          },
        },
      });
    if (path.endsWith("/cancel"))
      return route.fulfill({ json: { data: { id, status: "cancelled" } } });
    const submit = req.method() === "POST";
    if (submit) id = req.postDataJSON().id;
    return route.fulfill({
      json: {
        data: {
          id,
          tool: "antonyms",
          status: submit ? "completed" : "cancelled",
          expiresAt: new Date(Date.now() + 60000).toISOString(),
          result: submit
            ? {
                language: "en",
                tool: "antonyms",
                original: "bright",
                alternatives: ["dim", "dull"],
              }
            : null,
        },
      },
    });
  });
  // Use source mode so the key movements include the literal backticks.
  await page
    .getByRole("group", { name: "Editor mode" })
    .getByRole("button", { name: "Markdown", exact: true })
    .click();
  await content.focus();
  async function select(from: number, length = 6) {
    await content.press("Home");
    for (let index = 0; index < from; index++)
      await content.press("ArrowRight");
    for (let index = 0; index < length; index++)
      await content.press("Shift+ArrowRight");
    await content.press("Alt+Enter");
  }
  await select(text.lastIndexOf("bright") + 1, 3);
  await expect(
    page.getByRole("dialog", { name: "Writing suggestions", exact: true }),
  ).toBeVisible();
  expect(calls).toEqual([]);
  await page.keyboard.press("Escape");
  await select(text.indexOf("bright"));
  await expect(
    page.getByRole("dialog", { name: "Word choices for bright" }),
  ).toHaveCount(0);
  expect(calls).toEqual([]);
  await page.keyboard.press("Escape");
  await select(text.lastIndexOf("bright"));
  const card = page.getByRole("dialog", { name: "Word choices for bright" });
  await card.getByRole("button", { name: "Opposite words" }).click();
  await card
    .getByRole("button", { name: "Replace “bright” with “dim”" })
    .click();
  await expect(card.getByRole("status")).toHaveText(
    "Couldn’t confirm this word choice.",
  );
  await expect(content).toHaveText(text);
  expect(
    calls.filter((call) => call === "POST /api/grove/word-choices/requests"),
  ).toHaveLength(1);
});

test("Preview offers a compact return to Write without changing the draft", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const text = "Keep this draft as written.";
  await openDraft(page, text);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await page
    .getByRole("button", { name: "Spelling and grammar", exact: true })
    .click();
  const review = page.getByRole("dialog", { name: "Writing suggestions" });
  await expect(review.getByText("You’re in Preview.")).toBeVisible();
  expect((await review.boundingBox())!.height).toBeLessThan(250);
  await review.screenshot({
    path: info.outputPath("compact-preview-review.png"),
  });
  await review.getByRole("button", { name: "Switch to Write" }).click();
  await expect(review).toHaveCount(0);
  await expect(page.locator(".cm-content")).toHaveText(text);
});

for (const width of [1440, 390, 320]) {
  test.describe(`toolbar writing review at ${width}px`, () => {
    test.use({
      viewport: { width, height: width === 320 ? 480 : 900 },
      hasTouch: width < 600,
    });

    test("reviews existing and new issues with exact and similar actions and native Undo", async ({
      page,
    }, info) => {
      const source =
        "This is teh first note.\n\nThis is teh second note.\n\nThis is the the final note.";
      await openDraft(page, source);
      const editor = page.getByRole("textbox", {
        name: "What should stay with you?",
      });
      const toolbar = page.locator(".editor-heading");
      const review = toolbar.getByRole("button", {
        name: "Spelling and grammar",
        exact: true,
      });
      await expect(review).toBeVisible();
      const headerBounds = await toolbar.boundingBox();
      const reviewBounds = await review.boundingBox();
      expect(reviewBounds!.x + reviewBounds!.width).toBeLessThanOrEqual(width);
      expect(
        await toolbar.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      ).toBeLessThanOrEqual(1);
      if (width < 600) {
        expect(reviewBounds!.height).toBeGreaterThanOrEqual(44);
        expect(reviewBounds!.width).toBeGreaterThanOrEqual(44);
        expect(headerBounds!.height).toBeLessThanOrEqual(100);
      }
      await review.click();
      const list = page.getByRole("dialog", {
        name: "Writing suggestions",
        exact: true,
      });
      const typos = list
        .locator("li[data-writing-rule=spelling]")
        .filter({ hasText: "teh" });
      await expect(typos).toHaveCount(2, { timeout: 30000 });
      await expect(list.getByText(/On-device English checks/)).toHaveCount(0);
      await expect(
        typos.getByText("Possible spelling mistake.", { exact: true }),
      ).toHaveCount(0);
      await expect(
        list.locator("li[data-writing-rule=repetition]"),
      ).not.toHaveCount(0);
      await page.screenshot({
        path: info.outputPath("toolbar-writing-review.png"),
      });
      await page.keyboard.press("Escape");
      await expect(review).toBeFocused();
      await page.screenshot({
        path: info.outputPath("toolbar-writing-closed.png"),
      });
      await review.click();
      const alternatives = typos.first().locator("summary");
      await alternatives.focus();
      await alternatives.press("Enter");
      await expect(
        typos.first().locator("details .grove-writing-replacement").first(),
      ).toBeVisible();
      await alternatives.press("Enter");
      await typos
        .first()
        .getByRole("button", { name: "Ignore", exact: true })
        .click();
      await expect(typos).toHaveCount(1);
      await expect(editor).toContainText("teh first note.");
      await list
        .getByRole("button", { name: "Check writing", exact: true })
        .click();
      await expect(typos).toHaveCount(1);
      await typos
        .first()
        .getByRole("button", { name: "Apply “the”", exact: true })
        .click();
      await expect(typos).toHaveCount(0);
      await expect(editor).toContainText("the second note.");
      await page.keyboard.press("Escape");
      await expect(review).toBeFocused();
      await editor.focus();
      await page.keyboard.press(await writingHistoryKey(page));
      await expect(editor).toHaveText(source.replaceAll("\n", ""));

      // A fresh edit contributes new results without losing feedback in the
      // untouched paragraph. Batch actions only affect current matching spans.
      await editor.press(
        process.platform === "darwin" ? "Meta+End" : "Control+End",
      );
      await page.keyboard.insertText("\n\nThis is teh newest note.");
      await review.click();
      await list
        .getByRole("button", { name: "Check writing", exact: true })
        .click();
      await expect(typos).toHaveCount(2, { timeout: 30000 });
      await typos
        .first()
        .getByRole("button", {
          name: "Replace 2 matches with “the” in current suggestions",
          exact: true,
        })
        .click();
      await expect(typos).toHaveCount(0);
      await expect(editor).toContainText("teh first note.");
      await expect(editor).toContainText("the newest note.");
      await page.keyboard.press("Escape");
      await editor.focus();
      await page.keyboard.press(await writingHistoryKey(page));
      await expect(editor).toHaveText(
        `${source.replaceAll("\n", "")}This is teh newest note.`,
      );
      await review.click();
      await list
        .getByRole("button", { name: "Check writing", exact: true })
        .click();
      await expect(typos).toHaveCount(2, { timeout: 30000 });
      await typos
        .first()
        .getByRole("button", {
          name: "Ignore 2 matches in current suggestions for “teh”",
          exact: true,
        })
        .click();
      await expect(typos).toHaveCount(0);
      await expect(editor).toHaveText(
        `${source.replaceAll("\n", "")}This is teh newest note.`,
      );
      await expect(
        list.locator("li[data-writing-rule=repetition]"),
      ).not.toHaveCount(0);
      expect(
        await page.evaluate(() =>
          Object.values(localStorage).some((value) =>
            value.includes("teh newest"),
          ),
        ),
      ).toBe(false);
      await page.keyboard.press("Escape");
      await editor.press(
        process.platform === "darwin" ? "Meta+End" : "Control+End",
      );
      await page.keyboard.insertText("\n\nThis is teh later note.");
      await review.click();
      await list
        .getByRole("button", { name: "Check writing", exact: true })
        .click();
      await expect(typos).toHaveCount(1, { timeout: 30000 });
    });

    test("jumps to the exact offscreen issue and keeps editor identity and Undo", async ({
      page,
    }) => {
      const content = `${Array.from({ length: 40 }, (_, i) => `## Part ${i + 1}\n\nThis paragraph is ready to read.`).join("\n\n")}\n\nThis is teh final paragraph.`;
      await openDraft(page, content);
      const editor = page.getByRole("textbox", {
        name: "What should stay with you?",
      });
      const identity = await editor.elementHandle();
      await page
        .locator(".editor-heading")
        .getByRole("button", { name: "Spelling and grammar", exact: true })
        .click();
      const list = page.getByRole("dialog", {
        name: "Writing suggestions",
        exact: true,
      });
      const typo = list
        .locator("li[data-writing-rule=spelling]")
        .filter({ hasText: "teh" })
        .first();
      await expect(typo).toBeVisible({ timeout: 30000 });
      await typo.getByRole("button", { name: /Go to text/ }).click();
      await expect(list).not.toBeVisible();
      await expect(editor).toBeFocused();
      await expect
        .poll(() => page.evaluate(() => window.getSelection()?.toString()))
        .toBe("teh");
      await expect(
        page
          .locator(".codemirror-host .grove-writing-spelling")
          .filter({ hasText: "teh" }),
      ).toBeInViewport();
      expect(await identity?.evaluate((element) => element.isConnected)).toBe(
        true,
      );
      await expect(editor).toContainText("This is teh final paragraph.");
    });
  });
}

test("toolbar review explains paused checks without enabling checks or sending prose", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("grove.writing.settings.v1", '{"enabled":false}'),
  );
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/proofing\/(?:check|worker)/.test(request.url()))
      requests.push(request.url());
  });
  await openDraft(page);
  await page
    .locator(".editor-heading")
    .getByRole("button", { name: "Spelling and grammar", exact: true })
    .click();
  const list = page.getByRole("dialog", {
    name: "Writing suggestions",
    exact: true,
  });
  await expect(
    list.getByText("Writing checks are off.", { exact: true }),
  ).toBeVisible();
  await expect(
    list.getByRole("link", { name: "Writing settings" }),
  ).toHaveAttribute("href", "/app/settings");
  await expect(
    list.getByRole("button", { name: "Check writing", exact: true }),
  ).toHaveCount(0);
  await expect(list.getByText(/No issues found/)).toHaveCount(0);
  expect(requests).toEqual([]);
  expect(
    await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem("grove.writing.settings.v1")!).enabled,
    ),
  ).toBe(false);
});

test("toolbar retains an honest failed-check state and retries without changing text", async ({
  page,
}) => {
  let fail = true;
  await page.route(/\/proofing\/worker\.js\?/, async (route) => {
    if (fail) await route.abort("failed");
    else await route.continue();
  });
  await openDraft(page);
  await page
    .locator(".editor-heading")
    .getByRole("button", { name: "Spelling and grammar", exact: true })
    .click();
  const list = page.getByRole("dialog", {
    name: "Writing suggestions",
    exact: true,
  });
  await expect(list.getByRole("alert")).toContainText(
    "On-device checks couldn’t load",
    { timeout: 15000 },
  );
  await expect(list.getByText(/No issues found/)).toHaveCount(0);
  fail = false;
  await list
    .getByRole("button", { name: "Retry writing checks", exact: true })
    .click();
  await expect(list.locator(".grove-writing-list > li").first()).toBeVisible({
    timeout: 30000,
  });
  await expect(list.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "What should stay with you?" }),
  ).toContainText("teh checker");
});

test("similar corrections protect Markdown code and link destinations", async ({
  page,
}) => {
  const source =
    "Read **teh** draft.\n\nRead [teh notebook](https://private.example/teh).\n\n`teh`\n\n```txt\nteh\n```";
  await openDraft(page, source);
  const editor = page.getByRole("textbox", {
    name: "What should stay with you?",
  });
  await page
    .getByRole("group", { name: "Editor mode" })
    .getByRole("button", { name: "Markdown", exact: true })
    .click();
  await page
    .locator(".editor-heading")
    .getByRole("button", { name: "Spelling and grammar", exact: true })
    .click();
  const list = page.getByRole("dialog", {
    name: "Writing suggestions",
    exact: true,
  });
  const typos = list
    .locator("li[data-writing-rule=spelling]")
    .filter({ hasText: "teh" });
  await expect(typos).toHaveCount(2, { timeout: 30000 });
  await typos
    .first()
    .getByRole("button", {
      name: "Replace 2 matches with “the” in current suggestions",
      exact: true,
    })
    .click();
  await page.keyboard.press("Escape");
  const corrected = source
    .replace("**teh**", "**the**")
    .replace("[teh notebook]", "[the notebook]");
  await expect(editor).toHaveText(corrected.replaceAll("\n", ""));
  await editor.focus();
  await page.keyboard.press(await writingHistoryKey(page));
  await expect(editor).toHaveText(source.replaceAll("\n", ""));
});

test("manual toolbar corrections keep valid issues in untouched paragraphs", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("grove.writing.settings.v1", '{"automatic":false}'),
  );
  await openDraft(
    page,
    "This is teh first note.\n\nThis is the the final note.",
  );
  await page
    .locator(".editor-heading")
    .getByRole("button", { name: "Spelling and grammar", exact: true })
    .click();
  const list = page.getByRole("dialog", {
    name: "Writing suggestions",
    exact: true,
  });
  const typo = list
    .locator("li[data-writing-rule=spelling]")
    .filter({ hasText: "teh" });
  const repetition = list.locator("li[data-writing-rule=repetition]");
  await expect(typo).toHaveCount(1, { timeout: 30000 });
  await expect(repetition).toHaveCount(1);
  await typo.getByRole("button", { name: "Apply “the”", exact: true }).click();
  await expect(typo).toHaveCount(0);
  await expect(repetition).toHaveCount(1);
});

test("superseding a check during worker startup keeps the next check usable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("grove.writing.settings.v1", '{"automatic":false}');
  });
  const requested = page.waitForRequest(/\/proofing\/worker\.js\?/);
  const gate = Promise.withResolvers<void>();
  let requests = 0;
  await page.route(/\/proofing\/worker\.js\?/, async (route) => {
    requests++;
    await gate.promise;
    await route.continue();
  });
  await openDraft(page);
  const check = page.getByRole("button", {
    name: "Check writing",
    exact: true,
  });
  await check.click();
  await requested;
  await check.click();
  gate.resolve();
  await expect(page.locator(".grove-writing-status").first()).toContainText(
    /suggestion/,
  );
  expect(requests).toBe(1);
});

for (const width of [1440, 390, 320]) {
  test.describe(`webapp writing at ${width}px`, () => {
    test.use({
      viewport: { width, height: width === 320 ? 480 : 900 },
      hasTouch: width < 600,
    });
    test("quick correction keeps one primary fix, scrollable options and a single review handoff", async ({
      page,
    }, info) => {
      await openDraft(page, "This is teh notebook. This is a apple.");
      const typo = page.locator(".grove-writing-spelling").first();
      await expect(typo).toBeVisible();
      await typo.click();
      const card = page.locator(".grove-writing-card");
      await expect(card).toBeVisible();
      await expect(
        card.getByText("Possible spelling mistake.", { exact: true }),
      ).toHaveCount(0);
      await expect(
        card.locator(".grove-writing-replacements > button"),
      ).toHaveCount(1);
      await expect(card.locator(".grove-writing-excerpt")).toContainText("teh");
      const options = card.locator("summary");
      await options.click();
      await expect(
        card.getByRole("button", { name: "Add word “teh”", exact: true }),
      ).toBeVisible();
      await card.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      await expect(card).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(card).toBeVisible();
      await expect(options).toBeFocused();
      await expect(card.locator("details")).not.toHaveAttribute("open", "");
      await page.screenshot({
        path: info.outputPath(`quick-card-${width}.png`),
      });
      expect(
        (
          await new AxeBuilder({ page })
            .include(".grove-writing-card")
            .analyze()
        ).violations,
      ).toEqual([]);
      const source = await typo.boundingBox();
      const popup = await card.boundingBox();
      expect(popup!.x).toBeGreaterThanOrEqual(0);
      expect(popup!.x + popup!.width).toBeLessThanOrEqual(width);
      expect(
        popup!.y + popup!.height <= source!.y ||
          popup!.y >= source!.y + source!.height,
      ).toBe(true);
      await card
        .getByRole("button", { name: "All issues", exact: true })
        .click();
      await expect(card).toHaveCount(0);
      await expect(
        page.getByRole("dialog", { name: "Writing suggestions", exact: true }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("textbox", { name: "What should stay with you?" }),
      ).toBeFocused();
    });

    test("local proofing underlines, cards and one-click apply with undo", async ({
      page,
    }, info) => {
      await openDraft(page);
      const editor = page.getByRole("textbox", {
        name: "What should stay with you?",
      });
      // Engine + worker load lazily on first edit; status counts issues.
      const status = page.locator(".grove-writing-status");
      await expect(status.first()).toContainText(/suggestion/, {
        timeout: 30000,
      });
      await expect(
        page.locator(".codemirror-host .grove-writing-spelling").first(),
      ).toBeVisible();
      await page.screenshot({
        path: info.outputPath("writing-underlines.png"),
      });
      // Click the first underline to review it.
      const first = page
        .locator(".codemirror-host .grove-writing-spelling")
        .first();
      await first.click();
      const card = page.getByRole("dialog", {
        name: /Writing suggestion/,
      });
      await expect(card).toBeVisible();
      await page.screenshot({ path: info.outputPath("writing-card.png") });
      // Apply the first replacement with one click, then undo restores it.
      const before = await editor.textContent();
      const replacement = await card
        .locator(".grove-writing-replacement")
        .first()
        .textContent();
      await card.locator(".grove-writing-replacement").first().click();
      expect(await editor.textContent()).not.toBe(before);
      expect(replacement?.trim().length).toBeGreaterThan(0);
      await page.keyboard.press(await writingHistoryKey(page));
      // Native undo restores the exact original text.
      await expect(editor).toContainText("teh", { timeout: 5000 });
      // Dismissal returns focus to the editor for uninterrupted writing.
      await first.click();
      await expect(card).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(card).not.toBeVisible();
      await expect(editor).toBeFocused();
      await first.click();
      await expect(card).toBeVisible();
      await card.getByRole("button", { name: "Close suggestion" }).click();
      await expect(card).not.toBeVisible();
      await expect(editor).toBeFocused();
      await page.screenshot({ path: info.outputPath("writing-applied.png") });
    });

    test("all-issues list and settings switches govern checks", async ({
      page,
    }, info) => {
      await openDraft(page);
      // Settings navigation checks the account role; stay a plain member.
      await page.route("**/api/grove/admin", async (route) => {
        await route.fulfill({
          json: { success: true, data: { role: "member" } },
        });
      });
      const editor = page.getByRole("textbox", {
        name: "What should stay with you?",
      });
      await expect(page.locator(".grove-writing-status").first()).toContainText(
        /suggestion/,
        { timeout: 30000 },
      );
      await page.keyboard.press("Alt+Enter");
      const list = page.getByRole("dialog", { name: "Writing suggestions" });
      await expect(list).toBeVisible();
      await expect(
        list.locator(".grove-writing-list button").first(),
      ).toBeVisible();
      await page.screenshot({ path: info.outputPath("writing-list.png") });
      await page.keyboard.press("Escape");
      await expect(list).not.toBeVisible();
      // Disabling spelling from Settings removes spelling underlines only.
      await page.goto(`${base}/app/settings`);
      await expect(
        page.getByRole("heading", { name: "Writing", exact: true }),
      ).toBeVisible();
      await page.screenshot({ path: info.outputPath("writing-settings.png") });
      await page.getByLabel("Spelling", { exact: true }).click();
      await expect(
        page.getByLabel("Spelling", { exact: true }),
      ).not.toBeChecked();
      await page.goto(`${base}/app/memories/${draft.id}?mode=edit`);
      await expect(editor).toBeVisible();
      await expect(
        page.locator(".codemirror-host .grove-writing-spelling"),
      ).toHaveCount(0, { timeout: 30000 });
      // Grammar underlines from the same engine remain.
      await expect(
        page.locator(".codemirror-host .grove-writing-grammar").first(),
      ).toBeVisible({ timeout: 30000 });
    });
  });
}

test("switching to manual checks discards an automatic check still loading", async ({
  page,
}) => {
  const requested = page.waitForRequest(/\/proofing\/worker\.js\?/);
  const gate = Promise.withResolvers<void>();
  await page.route(/\/proofing\/worker\.js\?/, async (route) => {
    await gate.promise;
    await route.continue();
  });
  await openDraft(page);
  await requested;
  const checking = page.getByText("Checking…", { exact: true });
  await expect(checking).toBeVisible();
  // Preferences changed in another tab while the first check was waiting.
  const otherTab = await page.context().newPage();
  await otherTab.goto(`${base}/robots.txt`);
  await otherTab.evaluate(() => {
    localStorage.setItem("grove.writing.settings.v1", '{"automatic":false}');
  });
  const manual = page.getByRole("button", {
    name: "Check writing",
    exact: true,
  });
  await expect(manual).toBeVisible();
  await expect(checking).toHaveCount(0);
  gate.resolve();
  await manual.click();
  await expect(page.locator(".grove-writing-status").first()).toContainText(
    /suggestion/,
  );
});
