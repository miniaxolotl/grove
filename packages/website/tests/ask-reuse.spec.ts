import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fixture } from "./fixtures/workspace-fixture";
import { note } from "./fixtures/workspace-fixture";
import { answerChat } from "./fixtures/ask-answer";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;

for (const width of [1440, 390]) {
  test(`Ask keeps the message box at the bottom through opening, failure and retry at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page);
    const chat = answerChat(1);
    chat.scope = { includePersonal: true };
    chat.title = "Garden notes";
    chat.turns[0].question = "When should I move the seedlings?";
    const answer = "Move them once they have two sets of true leaves.";
    chat.turns[0].result = {
      message: answer,
      statements: [],
      webStatements: [],
      sources: [],
      proposal: null,
    };
    state.chats.set(chat.id, chat);
    const surface = page.locator(".ask-draft-surface");
    async function bottom() {
      const box = (await surface.boundingBox())!;
      const panel = (await page.locator(".ask-console").boundingBox())!;
      expect(panel.y + panel.height - box.y - box.height).toBeLessThanOrEqual(
        17,
      );
      expect(box.y + box.height).toBeLessThanOrEqual(900);
      return box.y + box.height;
    }
    await page.goto(`${base}/app/ask?fixtureOpening`);
    await expect(page.getByRole("status")).toHaveText("Opening Ask Grove…");
    await expect(page.locator(".ask-console").getByRole("button")).toHaveCount(
      0,
    );
    const shellBottom = await bottom();
    const shellHeight = (await surface.boundingBox())!.height;
    const shellTop = (await page.locator(".ask-console").boundingBox())!.y;
    await page.screenshot({ path: info.outputPath("route-opening.png") });

    const release = Promise.withResolvers<void>();
    await page.route(
      `**/api/grove/conversations/${chat.id}`,
      async (route) => {
        await release.promise;
        await route.fulfill({
          status: 503,
          json: {
            success: false,
            error: { code: "unavailable", message: "Unavailable" },
          },
        });
      },
      { times: 1 },
    );
    await page.goto(`${base}/app/ask?chat=${chat.id}`);
    const log = page.getByRole("log", { name: "Conversation" });
    await expect(log.getByRole("status")).toHaveText("Opening conversation…");
    const openingBottom = await bottom();
    expect(
      Math.abs((await surface.boundingBox())!.height - shellHeight),
    ).toBeLessThanOrEqual(8);
    expect(openingBottom).toBeCloseTo(shellBottom, 0);
    expect((await page.locator(".ask-console").boundingBox())!.y).toBeCloseTo(
      shellTop,
      0,
    );
    await page.screenshot({ path: info.outputPath("opening.png") });
    release.resolve();
    await expect(
      log.getByRole("heading", { name: "This conversation couldn’t open" }),
    ).toBeVisible();
    expect(await bottom()).toBeCloseTo(openingBottom, 0);
    await page.screenshot({ path: info.outputPath("error.png") });
    await log.getByRole("button", { name: "Retry conversation" }).click();
    await expect(log.getByText(answer)).toBeVisible();
    expect(await bottom()).toBeCloseTo(openingBottom, 0);
    await expect(log.getByRole("alert")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath("ready.png") });
  });
}

test("History distinguishes a loading list, failed lookup and confirmed empty list", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  const release = Promise.withResolvers<void>();
  await page.route(
    "**/api/grove/conversations/search",
    async (route) => {
      await release.promise;
      await route.fulfill({
        status: 503,
        json: {
          success: false,
          error: { code: "unavailable", message: "Unavailable" },
        },
      });
    },
    { times: 1 },
  );
  await page.goto(`${base}/app/ask`);
  await page.getByRole("button", { name: "History" }).click();
  const dialog = page.getByRole("dialog", { name: "Conversations" });
  await expect(dialog.getByRole("status")).toHaveText("Finding conversations…");
  await expect(dialog.locator(".ask-history-skeleton")).toBeVisible();
  await page.screenshot({ path: info.outputPath("history-loading.png") });
  release.resolve();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("status")).toBeEmpty();
  await expect(dialog.locator(".ask-history-skeleton")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Retry" }).click();
  await expect(dialog.getByRole("status")).toHaveText("0 conversations");
  await expect(
    dialog.getByRole("heading", {
      name: "Your conversations will appear here.",
    }),
  ).toBeVisible();
});

test("History explains a paused search and resumes after reconnecting", async ({
  page,
  context,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  await page.goto(`${base}/app/ask`);
  await page.getByRole("button", { name: "History" }).click();
  const dialog = page.getByRole("dialog", { name: "Conversations" });
  const status = dialog.getByRole("status");
  const search = dialog.getByRole("textbox", { name: "Find a conversation" });
  await expect(status).toHaveText("0 conversations");
  await context.setOffline(true);
  await search.fill("seedlings");
  await expect(status).toHaveText("Waiting for a connection…");
  await expect(dialog.locator(".ask-history-skeleton")).toHaveCount(0);
  await expect(dialog.getByText("No matching conversations")).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("history-offline.png") });
  await search.press("Tab");
  const clear = dialog.getByRole("button", {
    name: "Clear conversation search",
  });
  await expect(clear).toBeFocused();
  await clear.press("Enter");
  await expect(search).toBeFocused();
  await expect(status).toHaveText("Waiting for a connection…");
  await expect(
    dialog.getByText("Your conversations will appear here."),
  ).toBeHidden();
  await search.fill("seedlings");
  await expect(status).toHaveText("Waiting for a connection…");
  await context.setOffline(false);
  await expect(status).toHaveText("0 conversations found");
  await expect(dialog.getByText("No matching conversations")).toBeVisible();
  await expect(search).toBeFocused();
});

test("an empty Ask console shows the question field on a short phone", async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`${base}/app/ask`);
  const input = page.getByRole("textbox", { name: "Ask about your notes" });
  await expect(input).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByRole("button", { name: "Send question" }),
  ).toBeInViewport({
    ratio: 1,
  });
});

for (const [width, height] of [
  [1440, 900],
  [768, 700],
  [390, 700],
  [320, 480],
  [844, 390],
]) {
  test(`Ask reference reader keeps six complete body lines and source return at ${width}×${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height });
    const state = await fixture(page);
    const chat = answerChat(1);
    chat.turns[0].result = {
      message: "",
      statements: [
        {
          text: "Keep seedlings away from harsh light and water the soil gently. Check the soil before watering again. Give the plants enough room to grow. Continue observing the leaves rather than following a fixed timetable. Record changes in the garden notebook and review the source before changing the care routine.",
          sources: [{ id: note.id, version: note.version }],
        },
      ],
      sources: [note],
      proposal: null,
      webStatements: [],
    };
    state.chats.set(chat.id, chat);
    await page.goto(`${base}/app/ask?chat=${chat.id}`);
    const log = page.getByRole("log");
    await expect(page.locator(".ask-statement")).toBeVisible();
    const input = page.getByRole("textbox", { name: "Ask about your notes" });
    async function measure() {
      await log.scrollIntoViewIfNeeded();
      return log.evaluate((element) => {
        const body = element.querySelector(".ask-statement")!;
        element.scrollTop +=
          body.getBoundingClientRect().top -
          element.getBoundingClientRect().top -
          8;
        const range = document.createRange();
        range.selectNodeContents(body.firstChild!);
        const bounds = element.getBoundingClientRect();
        const lines = [...range.getClientRects()];
        const visible = lines.filter(
          (line) =>
            line.top >= Math.max(bounds.top, 0) &&
            line.bottom <= Math.min(bounds.bottom, innerHeight),
        ).length;
        return {
          visible,
          total: lines.length,
          height: element.clientHeight,
          lineHeight: parseFloat(getComputedStyle(body).lineHeight),
          width: innerWidth,
          pageWidth: document.documentElement.scrollWidth,
        };
      });
    }
    const ready = await measure();
    expect(ready.visible).toBeGreaterThanOrEqual(Math.min(6, ready.total));
    await input.fill("Keep my expanded draft\n".repeat(8));
    const expanded = await measure();
    expect(expanded.visible).toBeGreaterThanOrEqual(
      Math.min(6, expanded.total),
    );
    expect(expanded.pageWidth).toBeLessThanOrEqual(width);
    const citation = page.getByRole("button", { name: /^Read note 1:/ });
    await citation.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(citation).toBeFocused();
    await expect(input).toHaveValue("Keep my expanded draft\n".repeat(8));
    await info.attach("reading-budget", {
      body: JSON.stringify({ ready, expanded }),
      contentType: "application/json",
    });
  });
}

for (const width of [1440, 768, 390, 320]) {
  test(`Ask evidence, safe copy and clipboard recovery at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 900 });
    const state = await fixture(page);
    const chat = answerChat();
    state.chats.set(chat.id, chat);
    for (const [index, title] of [
      "Keyboard access and launch checklist",
      "Garden observations",
    ].entries()) {
      const other = answerChat(1);
      other.id = `00000000-0000-4000-a002-${String(index).padStart(12, "0")}`;
      other.title = title;
      state.chats.set(other.id, other);
    }
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            (window as unknown as { copied: string }).copied = text;
          },
        },
      });
    });
    await page.goto(`${base}/app/ask?chat=${chat.id}`);
    const turn = page.locator(".ask-turn").first();
    await expect(turn.getByRole("button", { name: /Read note 1:/ })).toHaveText(
      "Note 1",
    );
    await expect(
      turn.getByRole("button", { name: /Read document 1:/ }),
    ).toHaveText("Document 1");
    await turn.getByText("Document passages · 1", { exact: true }).click();
    await turn.getByRole("button", { name: /Document 1 Review.pdf/ }).click();
    await expect(page.getByRole("dialog")).toContainText(
      "HIDDEN_DOCUMENT_CANARY",
    );
    await page.keyboard.press("Escape");
    await expect(
      turn.getByRole("button", { name: /Document 1 Review.pdf/ }),
    ).toBeFocused();
    const copy = turn.getByRole("button", {
      name: "Copy answer to question 1",
      exact: true,
    });
    await copy.click();
    await expect(turn.getByRole("status")).toHaveText("Answer copied.");
    const text = await page.evaluate(
      () => (window as unknown as { copied: string }).copied,
    );
    expect(text).toContain("Sources (labels only)");
    expect(text).not.toMatch(/CANARY|https:/);
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => {
        throw new Error("denied");
      };
    });
    await copy.click();
    const manual = page.getByRole("dialog", {
      name: "Copy answer",
      exact: true,
    });
    await expect(
      manual.getByRole("textbox", { name: "Answer to copy" }),
    ).toHaveValue(text);
    await expect(manual.getByRole("textbox")).toBeFocused();
    expect(
      await manual
        .getByRole("textbox")
        .evaluate(
          (el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart,
        ),
    ).toBe(text.length);
    await page.keyboard.press("Escape");
    await expect(copy).toBeFocused();
    await page.screenshot({
      path: info.outputPath(`evidence-${width}.png`),
      fullPage: true,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      (await new AxeBuilder({ page }).include(".ask-console").analyze())
        .violations,
    ).toEqual([]);
    await page.evaluate(() => {
      for (const details of document.querySelectorAll<HTMLDetailsElement>(
        ".ask-sources",
      ))
        details.open = false;
      document.querySelector(".ask-conversation")!.scrollTop = 0;
      (document.activeElement as HTMLElement)?.blur();
    });
    await page.getByRole("log").scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`reading-${width}.png`) });
    if (width === 1440) {
      await copy.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath("actions-1440.png") });
    }
    await expect(
      page.getByRole("button", { name: "Latest reply", exact: true }),
    ).toBeVisible();
    const logBounds = await page.getByRole("log").boundingBox();
    const latestBounds = await page
      .getByRole("button", { name: "Latest reply", exact: true })
      .boundingBox();
    expect(latestBounds!.y).toBeGreaterThanOrEqual(
      logBounds!.y + logBounds!.height,
    );
    await page.getByRole("button", { name: "History", exact: true }).click();
    const history = page.getByRole("dialog", {
      name: "Conversations",
      exact: true,
    });
    await expect(
      history.getByText("Garden observations", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`history-${width}.png`),
    });
  });
}

test("copy rechecks authorization and never falls back to a retained answer on access failure", async ({
  page,
}) => {
  const state = await fixture(page);
  const chat = answerChat();
  state.chats.set(chat.id, chat);
  await page.goto(`${base}/app/ask?chat=${chat.id}`);
  await expect(page.locator(".ask-turn")).toHaveCount(2);
  let writes = 0;
  await page.exposeFunction("recordCopy", () => {
    writes++;
  });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: () =>
          (
            window as unknown as { recordCopy: () => Promise<void> }
          ).recordCopy(),
      },
    });
  });
  await page.route(`**/api/grove/conversations/${chat.id}`, (route) =>
    route.fulfill({
      status: 403,
      json: {
        success: false,
        error: { code: "forbidden", message: "PRIVATE_ERROR_CANARY" },
      },
    }),
  );
  await page
    .getByRole("button", { name: "Copy answer to question 1", exact: true })
    .click();
  await expect(
    page.getByText("This conversation is no longer available."),
  ).toBeVisible();
  expect(writes).toBe(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Reload conversation bypasses a fresh snapshot without resending or losing newer typing", async ({
  page,
}) => {
  const state = await fixture(page);
  const chat = answerChat(1);
  chat.turns[0] = {
    ...chat.turns[0],
    status: "failed",
    result: null,
    error: "Reply interrupted.",
  };
  state.chats.set(chat.id, chat);
  await page.goto(`${base}/app/ask?chat=${chat.id}`);
  await expect(
    page.getByText("Reply interrupted.", { exact: true }),
  ).toBeVisible();
  const input = page.getByRole("textbox", { name: "Ask about your notes" });
  await input.fill("Keep my newer question");
  chat.turns[0] = answerChat(1).turns[0];
  const before = state.calls.filter(
    (c) => c.path === `/conversations/${chat.id}`,
  ).length;
  await page
    .getByRole("button", { name: "Reload conversation", exact: true })
    .click();
  await expect(
    page.getByText("Here is the review plan.", { exact: true }),
  ).toBeVisible();
  expect(
    state.calls.filter((c) => c.path === `/conversations/${chat.id}`),
  ).toHaveLength(before + 1);
  expect(state.calls.filter((c) => c.path.endsWith("/turns"))).toHaveLength(0);
  await expect(input).toHaveValue("Keep my newer question");
});

test("pending sends gate History and a delayed response cannot replace a later conversation", async ({
  page,
}) => {
  const state = await fixture(page);
  const first = answerChat(1),
    second = answerChat(1);
  second.id = "00000000-0000-4000-a000-000000000092";
  second.title = "Second conversation";
  state.chats.set(first.id, first);
  state.chats.set(second.id, second);
  const entered = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>(),
    handled = Promise.withResolvers<void>();
  await page.route(
    `**/api/grove/conversations/${first.id}/turns`,
    async (route) => {
      const input = route.request().postDataJSON();
      first.version++;
      first.turns.push({
        id: input.id,
        question: input.query,
        format: input.format,
        effort: input.effort,
        expectedVersion: input.expectedVersion,
        status: "pending",
        result: null,
        error: null,
        createdAt: first.updatedAt,
        work: {
          id: input.id,
          status: "queued",
          expiresAt: "2030-01-01T00:00:00Z",
        },
      });
      entered.resolve();
      await release.promise;
      try {
        await route.fulfill({
          status: 202,
          json: { success: true, data: first },
        });
      } finally {
        handled.resolve();
      }
    },
  );
  await page.goto(`${base}/app/ask?chat=${first.id}`);
  const input = page.getByRole("textbox", { name: "Ask about your notes" });
  await input.fill("Keep working in the first conversation");
  await page
    .getByRole("button", { name: "Send question", exact: true })
    .click();
  await entered.promise;
  await expect(
    page.getByRole("button", { name: "History", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "New conversation", exact: true })
    .click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page
    .locator(`.ask-history-open[data-conversation-id="${second.id}"]`)
    .click();
  await expect(page.locator(".ask-current-conversation h2")).toHaveText(
    second.title,
  );
  await input.fill("Keep this second-conversation draft");
  release.resolve();
  await handled.promise;
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(page.locator(".ask-current-conversation h2")).toHaveText(
    second.title,
  );
  await expect(input).toHaveValue("Keep this second-conversation draft");
  await expect(
    page.getByRole("button", { name: "Stop answer", exact: true }),
  ).toHaveCount(0);
  expect(state.calls.filter((c) => c.path.endsWith("/turns"))).toHaveLength(0);
});

test("manual copy text is cleared when refreshed source access removes the answer", async ({
  page,
}) => {
  await page.clock.install();
  const state = await fixture(page);
  const chat = answerChat(1);
  state.chats.set(chat.id, chat);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
    });
  });
  await page.goto(`${base}/app/ask?chat=${chat.id}`);
  await page
    .getByRole("button", { name: "Copy answer to question 1", exact: true })
    .click();
  await expect(
    page.getByRole("textbox", { name: "Answer to copy" }),
  ).toBeVisible();
  await page.clock.fastForward(61_000);
  await expect(
    page.getByRole("textbox", { name: "Answer to copy" }),
  ).toBeVisible();
  chat.turns[0].result = {
    message: "These sources are no longer available.",
    statements: [],
    sources: [],
    webStatements: [],
    proposal: null,
    stale: true,
  };
  await page.clock.fastForward(61_000);
  await expect(
    page.getByRole("dialog", { name: "Copy answer", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "Answer to copy" }),
  ).toHaveCount(0);
  await expect(page.locator(".ask-statement")).toHaveText(
    "These sources are no longer available.",
  );
});

test("older refresh creates a new turn, preserves a newer draft, and revision never replays an old ID", async ({
  page,
}) => {
  const state = await fixture(page);
  const chat = answerChat();
  state.chats.set(chat.id, chat);
  await page.goto(`${base}/app/ask?chat=${chat.id}`);
  const input = page.getByRole("textbox", { name: "Ask about your notes" });
  await input.fill("Keep this newer draft");
  await expect(
    page.getByRole("button", { name: "Revise question 1", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Refresh sources", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toContainText("one Ask action");
  await page
    .getByRole("button", { name: "Create fresh reply", exact: true })
    .click();
  await expect(page.locator(".ask-turn")).toHaveCount(3);
  await expect(input).toHaveValue("Keep this newer draft");
  const fresh = state.calls.findLast((c) => c.path.endsWith("/turns"))!.body;
  expect(fresh).toMatchObject({
    query: chat.turns[0].question,
    refreshSources: true,
    expectedVersion: 2,
    effort: "quick",
  });
  expect(fresh.id).not.toBe(chat.turns[0].id);
  await input.fill("");
  await page
    .getByRole("button", { name: "Revise question 1", exact: true })
    .click();
  await expect(input).toHaveValue("Review question 1");
  await input.fill("Revised question");
  await page
    .getByRole("button", { name: "Send question", exact: true })
    .click();
  await expect(page.locator(".ask-turn")).toHaveCount(4);
  const revised = state.calls.findLast((c) => c.path.endsWith("/turns"))!.body;
  expect(revised.id).not.toBe(chat.turns[0].id);
  expect(revised).toMatchObject({
    query: "Revised question",
    expectedVersion: 3,
  });
});

test("100-turn conversation stays readable and scope-confirmed handoff transfers only the draft", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 480 });
  const state = await fixture(page);
  const chat = answerChat(100);
  state.chats.set(chat.id, chat);
  const started = performance.now();
  await page.goto(`${base}/app/ask?chat=${chat.id}`);
  await expect(page.locator(".ask-turn")).toHaveCount(100);
  const mountedMs = performance.now() - started;
  await info.attach("100-turn-reading", {
    body: JSON.stringify({ mountedMs, turns: 100, width: 320, height: 480 }),
    contentType: "application/json",
  });
  const input = page.getByRole("textbox", { name: "Ask about your notes" });
  await input.fill("Continue reviewing");
  await expect(
    page.getByRole("button", { name: "Send question", exact: true }),
  ).toBeDisabled();
  await expect(
    page.locator('[data-blocker="conversation_full"]'),
  ).toContainText("This conversation is full.");
  await page.getByText("Conversation context", { exact: true }).click();
  await expect(page.getByText(/last eight completed answers/)).toBeVisible();
  await page
    .getByRole("button", {
      name: "Continue in a new conversation",
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(
    "Answers, selected sources and attachments stay",
  );
  await dialog.getByRole("radio", { name: "All notes", exact: true }).check();
  await dialog
    .getByRole("button", { name: "Continue with draft", exact: true })
    .click();
  await expect(page.locator(".ask-turn")).toHaveCount(0);
  await expect(input).toHaveValue("Continue reviewing");
  await expect(
    page.getByRole("combobox", { name: "Look in notebook" }),
  ).toContainText("All notes");
  expect(state.calls.filter((c) => c.path.endsWith("/turns"))).toHaveLength(0);
});

test("empty source selection explains blocked Send and keeps explicit source recovery", async ({
  page,
}) => {
  const state = await fixture(page);
  await page.goto(`${base}/app/ask`);
  const input = page.getByRole("textbox", { name: "Ask about your notes" });
  await input.fill("Keep this source-scoped question");
  await page
    .getByRole("button", { name: "Add to question" })
    .press("ArrowDown");
  await expect(
    page.getByRole("button", { name: "Attach documents" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page
    .getByRole("button", { name: "Choose notes or notebooks" })
    .press("Enter");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Review preferences Unfiled/ })
    .click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page.getByText(
      "This question only. No attachments, web or previous answers. Edits still need review.",
    ),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Remove note: Review preferences",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", { name: "Send question", exact: true }),
  ).toBeDisabled();
  await expect(input).toHaveAccessibleDescription(/No sources selected/);
  await input.press("Control+Enter");
  expect(state.calls.filter((c) => c.path.endsWith("/turns"))).toHaveLength(0);
  await page
    .locator('[data-blocker="sources_empty"]')
    .getByRole("button", { name: "Choose sources", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Choose sources", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Use automatic sources", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Send question", exact: true }),
  ).toBeEnabled();
  await expect(input).toHaveValue("Keep this source-scoped question");
});

test("file blockers link to one retryable failure and preserve the question", async ({
  page,
}) => {
  const state = await fixture(page);
  const chat = answerChat(1);
  state.chats.set(chat.id, chat);
  await page.route("**/api/grove/conversations/*/documents", (route) =>
    route.fulfill({
      json: {
        success: true,
        data: {
          version: 1,
          documents: [
            {
              id: "file-retry",
              filename: "Review.pdf",
              bytes: 25,
              status: "failed",
              error: "PRIVATE_ERROR_CANARY",
              pages: 3,
              emptyPages: [],
              accepted: false,
              taskId: "task-retry",
              retryable: true,
            },
          ],
        },
      },
    }),
  );
  await page.goto(`${base}/app/ask?chat=${chat.id}`);
  const input = page.getByRole("textbox", { name: "Ask about your notes" });
  await input.fill("Read the review");
  await expect(
    page.getByText(
      "Could not read this file. Retry or remove it to continue.",
      { exact: true },
    ),
  ).toHaveCount(1);
  await expect(input).toHaveAccessibleDescription(/Attachments need attention/);
  await page
    .getByRole("button", { name: "Review attachments", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Retry reading", exact: true }),
  ).toBeFocused();
  await expect(input).toHaveValue("Read the review");
  await expect(page.getByText("PRIVATE_ERROR_CANARY")).toHaveCount(0);
});

test.describe("touch composer", () => {
  test.use({ hasTouch: true, isMobile: true });
  test("passive open leaves the keyboard closed and IME Enter never sends", async ({
    page,
  }) => {
    const state = await fixture(page);
    const chat = answerChat(1);
    state.chats.set(chat.id, chat);
    await page.goto(`${base}/app/ask?chat=${chat.id}`);
    const input = page.getByRole("textbox", { name: "Ask about your notes" });
    await expect(page.locator(".ask-turn")).toHaveCount(1);
    await expect(input).not.toBeFocused();
    await input.fill("正在输入");
    await input.dispatchEvent("keydown", {
      key: "Enter",
      code: "Enter",
      isComposing: true,
      keyCode: 229,
    });
    expect(state.calls.filter((c) => c.path.endsWith("/turns"))).toHaveLength(
      0,
    );
    await input.press("Enter");
    await expect(input).toHaveValue("正在输入\n");
    expect(state.calls.filter((c) => c.path.endsWith("/turns"))).toHaveLength(
      0,
    );
  });
});
