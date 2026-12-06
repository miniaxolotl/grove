import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { newShareToken } from "./fixtures/share-token";
import type {
  DiscussionAction,
  DiscussionResult,
} from "@lib/shared/shared-discussions";

test("signed-out visitors can recover a discussion read without a posting form", async ({
  page,
  request,
}) => {
  const token = newShareToken();
  const fixture = `http://127.0.0.1:${process.env.SHARING_TEST_PORT || 4378}/_fixture/${token}`;
  const id = "00000000-0000-4000-a000-000000000080";
  const publicDiscussion: DiscussionResult = {
    permission: "comment",
    signedIn: false,
    owner: false,
    noteVersion: 1,
    page: 0,
    hasMore: false,
    threadId: id,
    threads: [
      {
        id,
        version: 1,
        opening: "Packed for Friday.",
        resolved: false,
        excerpt: null,
        range: null,
      },
    ],
    messages: [
      {
        id,
        body: "Packed for Friday.",
        displayName: "Rowan",
        createdAt: "2026-12-06T12:00:00Z",
        mine: false,
      },
    ],
  };
  await request.post(fixture, {
    data: {
      discussion: { permission: "comment", version: 1 },
      publicDiscussion,
    },
  });
  try {
    await page.goto(`/s/${token}`);
    await page.route("**/notes/*/discussions", (route) =>
      route.fulfill({ status: 503, json: {} }),
    );
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Comments" });
    await expect(panel.getByRole("alert")).toBeVisible();
    await page.unroute("**/notes/*/discussions");
    await panel.getByRole("button", { name: "Check comments" }).click();
    await expect(
      panel.getByText("Packed for Friday.", { exact: true }),
    ).toBeVisible();
    await expect(panel.getByRole("textbox")).toHaveCount(0);
    const signIn = panel.getByRole("link", { name: "Sign in to comment" });
    await expect(signIn).toHaveAttribute("href", "/sign-in");
    await expect(signIn).toHaveAttribute("rel", /noreferrer/);
    await page.setViewportSize({ width: 320, height: 440 });
    await panel.getByRole("button", { name: "Close comments" }).click();
    const longWord = "W".repeat(4000);
    publicDiscussion.messages[0].body = longWord;
    publicDiscussion.messages[0].displayName = "W".repeat(60);
    await request.post(fixture, {
      data: {
        discussion: { permission: "comment", version: 1 },
        publicDiscussion,
      },
    });
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    await expect(panel.getByText(longWord, { exact: true })).toBeVisible();
    await signIn.scrollIntoViewIfNeeded();
    await expect(signIn).toBeInViewport({ ratio: 1 });
    await expect(
      panel.getByRole("button", { name: "Close comments" }),
    ).toBeInViewport({ ratio: 1 });
    expect(
      await panel
        .locator(".shared-discussion-body")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
  } finally {
    await request.post(fixture, { data: {} });
  }
});

test("two readers can discuss a selected passage and the whole note without duplicating an uncertain reply", async ({
  page,
  browser,
  request,
  baseURL,
}, info) => {
  const token = newShareToken(),
    root = `/s/${token}`;
  const title = "Winter field notes";
  const content = `# ${title}\r\n\r\nBring a **field recorder**. Keep the spare field recorder indoors.\r\n\r\n## Packing list\r\n\r\nWrite down what worked before the next trip.`;
  const fixture = `http://127.0.0.1:${process.env.SHARING_TEST_PORT || 4378}/_fixture/${token}`;
  const threads: DiscussionResult["threads"] = [];
  const messages = new Map<string, DiscussionResult["messages"]>();
  const receipts = new Set<string>();
  let loseReply = true,
    revoked = false;
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 700 },
  });
  const second = await context.newPage();
  async function routes(p: Page, name: string) {
    for (const signed of [false, true])
      await p.route(
        signed ? "**/api/grove/shared-discussions" : "**/notes/*/discussions",
        async (route) => {
          if (revoked) return route.fulfill({ status: 404, json: {} });
          const input = route.request().postDataJSON();
          const action: DiscussionAction = signed ? input.action : input;
          let threadId = "threadId" in action ? action.threadId : undefined;
          if (action.action === "create" || action.action === "reply") {
            expect(signed).toBe(true);
            expect(input.session).toBe(name);
            if (action.action === "create") threadId = action.operationId;
            if (!receipts.has(action.operationId)) {
              receipts.add(action.operationId);
              if (action.action === "create") {
                if (action.selection) {
                  expect(action.selection.from).toBe(
                    content.indexOf("field recorder"),
                  );
                  expect(
                    content.slice(action.selection.from, action.selection.to),
                  ).toBe("field recorder");
                }
                threads.push({
                  id: threadId!,
                  version: 1,
                  opening: action.body,
                  resolved: false,
                  excerpt: action.selection ? "field recorder" : null,
                  range: action.selection,
                });
                messages.set(threadId!, []);
              } else threads.find((t) => t.id === threadId)!.version++;
              messages.get(threadId!)!.push({
                id: action.operationId,
                body: action.body,
                displayName: action.displayName,
                createdAt: "2026-12-06T12:00:00Z",
                mine: false,
              });
              if (action.action === "reply" && loseReply) {
                loseReply = false;
                return route.abort();
              }
            }
          }
          threadId ??= threads.length === 1 ? threads[0].id : undefined;
          const result: DiscussionResult = {
            signedIn: signed,
            owner: false,
            permission: "comment",
            noteVersion: 1,
            threads,
            threadId: threadId ?? null,
            messages: (messages.get(threadId ?? "") ?? []).map((m) => ({
              ...m,
              mine: signed && m.displayName === name,
            })),
            page: 0,
            hasMore: false,
            ...(signed ? { session: name } : {}),
          };
          await route.fulfill({
            json: signed ? { success: true, data: result } : result,
          });
        },
      );
  }
  try {
    await request.post(fixture, {
      data: {
        title,
        content,
        discussion: { permission: "comment", version: 1 },
      },
    });
    await routes(page, "Rowan");
    await routes(second, "Morgan");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(root);
    await expect(page.locator("strong [data-saved-from]")).toHaveText(
      "field recorder",
    );
    await page.locator("strong [data-saved-from]").evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el.firstChild!);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    });
    const launcher = page.getByRole("button", {
      name: "Comments",
      exact: true,
    });
    await launcher.click();
    const panel = page.getByRole("dialog", { name: "Comments" });
    await panel.getByRole("button", { name: "Add comment" }).click();
    await expect(panel.locator("blockquote")).toHaveText("field recorder");
    await panel.getByLabel("Public name").fill("Rowan");
    await panel
      .getByLabel("Comment", { exact: true })
      .fill("Which batteries does it take?");
    await panel.getByRole("button", { name: "Post comment" }).click();
    await expect(
      panel.getByText("Which batteries does it take?", { exact: true }),
    ).toBeVisible();
    await panel.getByRole("button", { name: "Close comments" }).click();
    await expect(launcher).toBeFocused();
    await expect(page.locator(".shared-mark-button")).toHaveCount(1);
    await launcher.click();
    await panel.getByRole("button", { name: "Add comment" }).click();
    await expect(panel.locator("blockquote")).toHaveText("Whole note");
    await panel
      .getByLabel("Comment", { exact: true })
      .fill("Ready for Friday.");
    await panel.getByRole("button", { name: "Post comment" }).click();
    await expect(
      panel.getByText("Ready for Friday.", { exact: true }),
    ).toBeVisible();
    await panel.getByRole("button", { name: "Close comments" }).click();
    await page.locator(".shared-mark-button").click();
    await expect(
      panel.getByText("Which batteries does it take?", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath("shared-discussion-desktop.png"),
    });
    await second.goto(root);
    await second.getByRole("button", { name: "Comments", exact: true }).click();
    const mobile = second.getByRole("dialog", { name: "Comments" });
    await mobile
      .getByRole("button", { name: "Which batteries does it take?" })
      .click();
    await mobile.getByLabel("Public name").fill("Morgan");
    await mobile.getByLabel("Reply", { exact: true }).fill("Two AA batteries.");
    await mobile.getByRole("button", { name: "Post reply" }).click();
    await expect(mobile.getByRole("alert")).toContainText("not confirmed");
    await mobile
      .getByRole("textbox", { name: "Reply", exact: true })
      .fill("Pack a spare pair.");
    await mobile.getByRole("button", { name: "Retry change" }).click();
    await expect(
      mobile.getByText("Two AA batteries.", { exact: true }),
    ).toHaveCount(1);
    await expect(
      mobile.getByRole("textbox", { name: "Reply", exact: true }),
    ).toHaveValue("Pack a spare pair.");
    expect(
      (await new AxeBuilder({ page: second }).include("dialog[open]").analyze())
        .violations,
    ).toEqual([]);
    const submit = mobile.getByRole("button", { name: "Post reply" });
    for (const viewport of [
      { width: 320, height: 440 },
      { width: 390, height: 700 },
    ]) {
      await second.setViewportSize(viewport);
      // Resize and visualViewport events can land in different frames.
      // Measure the panel and its action in the same layout snapshot.
      await expect
        .poll(() =>
          submit.evaluate((el) => {
            const panel = el.closest("dialog")!.getBoundingClientRect();
            const action = el.getBoundingClientRect();
            return (
              action.top >= panel.top &&
              action.bottom <= panel.bottom &&
              action.left >= panel.left &&
              action.right <= panel.right &&
              panel.top >= 0 &&
              panel.bottom <= window.innerHeight &&
              panel.left >= 0 &&
              panel.right <= window.innerWidth
            );
          }),
        )
        .toBe(true);
      expect(
        await mobile.evaluate((el) =>
          [el, ...el.querySelectorAll(".shared-discussion-body")].every(
            (node) => node.scrollWidth <= node.clientWidth,
          ),
        ),
      ).toBe(true);
    }
    await second.screenshot({
      path: info.outputPath("shared-discussion-phone.png"),
    });
    await mobile.getByRole("button", { name: "Go to passage" }).click();
    expect(await second.evaluate(() => getSelection()?.toString())).toBe(
      "field recorder",
    );
    revoked = true;
    // The discussion endpoint is gone but the note can still be read.
    await request.post(fixture, { data: { title, content } });
    await second.locator(".shared-mark-button").click();
    await expect(second.locator("article h1")).toHaveText(title);
    await expect(
      second.getByRole("button", { name: "Comments", exact: true }),
    ).toHaveCount(0);
    await expect(second.getByText("Pack a spare pair.")).toHaveCount(0);
    await request.post(fixture, { data: { revoked: true } });
    await panel.getByRole("button", { name: "Close comments" }).click();
    await launcher.click();
    await expect(page.locator("article h1")).toHaveText(
      "This link is unavailable",
    );
  } finally {
    await context.close();
    await request.post(fixture, { data: {} });
  }
});
