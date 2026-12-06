import { expect, test } from "@playwright/test";
import { fixture, note } from "./fixtures/workspace-fixture";
import type {
  CommentMessage,
  CommentMutation,
  CommentThread,
} from "@lib/shared/note-comments";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
test("a malformed comments response leaves the note readable and can be retried", async ({
  page,
}) => {
  await fixture(page, [note]);
  let data: unknown = [];
  await page.route(`**/api/grove/memories/${note.id}/comments`, (route) =>
    route.fulfill({ json: { success: true, data } }),
  );
  await page.goto(`${base}/app/memories/${note.id}`);
  await expect(page.locator(".editor-preview")).toContainText(
    "Review preferences",
  );
  await page.getByRole("button", { name: "Comments", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Comments" });
  await expect(dialog.getByRole("alert")).toContainText(
    "Comments couldn’t load.",
  );
  data = { noteVersion: note.version, threads: [] };
  await dialog.getByRole("button", { name: "Retry comments" }).click();
  await expect(dialog.getByText("No open comments")).toBeVisible();
});

for (const width of [1440, 390, 320]) {
  test(`passage review and unfinished replies at ${width}px`, async ({
    page,
  }, info) => {
    const content =
      "# Winter fieldwork\n\nConfirm the survey dates.\n\nBring the spare recorder.";
    await page.setViewportSize({ width, height: width === 320 ? 540 : 880 });
    await fixture(page, [{ ...note, content }]);
    const threads: CommentThread[] = [
      "survey dates",
      "spare recorder",
      "spare recorder",
    ].map((excerpt, i) => ({
      id: `10000000-0000-4000-8000-00000000000${i}`,
      version: 1,
      resolved: false,
      excerpt,
      range: {
        from: content.indexOf(excerpt),
        to: content.indexOf(excerpt) + excerpt.length,
      },
    }));
    threads.push({
      ...threads[0],
      id: "10000000-0000-4000-8000-000000000003",
      range: null,
      excerpt: "last year's map",
    });
    let previousReply: CommentMutation | undefined;
    const messages: Record<string, CommentMessage[]> = Object.fromEntries(
      threads.map((t, i) => [
        t.id,
        [
          {
            id: t.id,
            root: true,
            body: [
              "Check with the field team.",
              "Is the battery charged?",
              "Does it fit in the case?",
              "Bring the updated map.",
            ][i],
          },
        ],
      ]),
    );
    await page.route(
      `**/api/grove/memories/${note.id}/comments**`,
      async (route) => {
        if (route.request().method() === "POST") {
          const input = route.request().postDataJSON() as CommentMutation;
          const id =
            input.action === "create" ? input.operationId : input.threadId;
          if (input.action === "create") {
            const { from, to } = input.selection;
            expect(content.slice(from, to)).toBe("recorder.");
            threads.push({
              id,
              version: 1,
              resolved: false,
              excerpt: "recorder.",
              range: { from, to },
            });
            messages[id] = [{ id, body: input.body, root: true }];
          } else if (input.action === "resolve") {
            const thread = threads.find((t) => t.id === id)!;
            thread.version++;
            thread.resolved = input.resolved;
          } else if (input.action === "reply") {
            if (!previousReply) {
              previousReply = input;
              messages[id].push({
                id: input.operationId,
                root: false,
                body: input.body,
              });
              threads.find((t) => t.id === id)!.version++;
              return route.abort("failed");
            }
            expect(input).toEqual(previousReply);
          } else if (input.action === "reattach") {
            const thread = threads.find((t) => t.id === id)!;
            expect(thread.version).toBe(input.threadVersion);
            expect(input.noteVersion).toBe(1);
            const { from, to } = input.selection;
            expect(content.slice(from, to)).toBe("recorder.");
            thread.range = { from, to };
            thread.version++;
          } else throw new Error(`Unexpected comment action: ${input.action}`);
          return route.fulfill({
            json: { success: true, data: { threadId: id } },
          });
        }
        const last = new URL(route.request().url()).pathname.split("/").pop()!;
        return route.fulfill({
          json: {
            success: true,
            data:
              last === "comments"
                ? {
                    noteVersion: 1,
                    threads: threads.map((t) => ({
                      ...t,
                      opening: messages[t.id][0].body,
                    })),
                  }
                : { messages: messages[last], hasMore: false },
          },
        });
      },
    );
    await page.goto(`${base}/app/memories/${note.id}?mode=edit`);
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Comments" });
    const reply = dialog.getByRole("textbox", { name: "Reply", exact: true });
    const conversation = dialog.getByRole("list");
    await expect(
      conversation.getByText("Check with the field team."),
    ).toBeVisible();
    await reply.fill("Ask about Tuesday.");
    const picker = dialog.getByRole("combobox", { name: "Discussion" });
    await picker.selectOption({ label: "2. Is the battery charged?" });
    await expect(
      conversation.getByText("Is the battery charged?"),
    ).toBeVisible();
    await reply.fill("Pack a charger.");
    await picker.selectOption(threads[0].id);
    await expect(reply).toHaveValue("Ask about Tuesday.");
    await dialog.press("Escape");
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    await expect(reply).toHaveValue("Ask about Tuesday.");
    await page.screenshot({ path: info.outputPath(`comments-${width}.png`) });
    await dialog.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect(reply).toHaveValue("Pack a charger.");
    await expect(
      dialog.getByRole("combobox", { name: "Discussion" }),
    ).toBeFocused();
    await dialog.press("Escape");
    const marker = page.getByRole("button", {
      name: "Open 2 comments on spare recorder",
      exact: true,
    });
    await marker.focus();
    await marker.press("Enter");
    await expect(reply).toHaveValue("Pack a charger.");
    await dialog.getByRole("button", { name: "Post reply" }).click();
    await expect(dialog.getByRole("alert")).toContainText(
      "Reply not confirmed",
    );
    await reply.fill("Also pack spare batteries.");
    await dialog.getByRole("button", { name: "Retry reply" }).click();
    await expect(
      dialog.getByText("Pack a charger.", { exact: true }),
    ).toBeVisible();
    await expect(reply).toHaveValue("Also pack spare batteries.");
    await dialog
      .getByRole("combobox", { name: "Discussion" })
      .selectOption(threads[3].id);
    await expect(
      dialog.getByText("Passage changed", { exact: true }),
    ).toBeVisible();
    if (width === 390)
      await page.screenshot({ path: info.outputPath("detached-390.png") });
    await dialog.getByRole("button", { name: "Resolved", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Reopen" })).toBeVisible();
    if (width === 390)
      await page.screenshot({ path: info.outputPath("resolved-390.png") });
    await dialog.press("Escape");
    await page.getByRole("button", { name: "Markdown", exact: true }).click();
    const editor = page.getByRole("textbox", {
      name: "What should stay with you?",
    });
    await editor.focus();
    await editor.press("Control+End");
    for (let i = 0; i < "recorder.".length; i++)
      await editor.press("Shift+ArrowLeft");
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    await dialog
      .getByRole("textbox", { name: "Comment", exact: true })
      .fill("Test it before departure.");
    await dialog
      .getByRole("button", { name: "Add comment", exact: true })
      .click();
    await expect(
      conversation.getByText("Test it before departure."),
    ).toBeVisible();
    await dialog
      .getByRole("combobox", { name: "Discussion" })
      .selectOption(threads[3].id);
    await dialog.getByRole("button", { name: "Choose new passage" }).click();
    await editor.focus();
    await editor.press("Control+End");
    for (let i = 0; i < "recorder.".length; i++)
      await editor.press("Shift+ArrowLeft");
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    await dialog.getByRole("button", { name: "Attach here" }).click();
    await expect(
      conversation.getByText("Bring the updated map."),
    ).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Go to passage" }),
    ).toBeEnabled();
  });
}
