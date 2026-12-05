import { expect, test } from "@playwright/test";
import { fixture, note } from "./fixtures/workspace-fixture";
import type {
  CommentMessage,
  CommentMutation,
  CommentThread,
} from "@lib/shared/note-comments";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
for (const width of [1440, 390, 320]) {
  test(`passage review and unfinished replies at ${width}px`, async ({
    page,
  }, info) => {
    const content =
      "# Winter fieldwork\n\nConfirm the survey dates.\n\nBring the spare recorder.";
    await page.setViewportSize({ width, height: width === 320 ? 540 : 880 });
    await fixture(page, [{ ...note, content }]);
    const threads: CommentThread[] = ["survey dates", "spare recorder"].map(
      (excerpt, i) => ({
        id: `10000000-0000-4000-8000-00000000000${i}`,
        version: 1,
        resolved: false,
        excerpt,
        range: {
          from: content.indexOf(excerpt),
          to: content.indexOf(excerpt) + excerpt.length,
        },
      }),
    );
    const messages: Record<string, CommentMessage[]> = Object.fromEntries(
      threads.map((t, i) => [
        t.id,
        [
          {
            id: t.id,
            root: true,
            body: i ? "Is the battery charged?" : "Check with the field team.",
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
          } else throw new Error(`Unexpected comment action: ${input.action}`);
          return route.fulfill({
            json: { success: true, data: { threadId: id } },
          });
        }
        const last = route.request().url().split("/").pop()!;
        return route.fulfill({
          json: {
            success: true,
            data:
              last === "comments"
                ? { noteVersion: 1, threads }
                : messages[last],
          },
        });
      },
    );
    await page.goto(`${base}/app/memories/${note.id}?mode=edit`);
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Comments" });
    const reply = dialog.getByRole("textbox", { name: "Reply", exact: true });
    await expect(dialog.getByText("Check with the field team.")).toBeVisible();
    await reply.fill("Ask about Tuesday.");
    await dialog.getByRole("button", { name: "Next", exact: true }).click();
    await expect(dialog.getByText("Is the battery charged?")).toBeVisible();
    await reply.fill("Pack a charger.");
    await dialog.getByRole("button", { name: "Previous", exact: true }).click();
    await expect(reply).toHaveValue("Ask about Tuesday.");
    await dialog.press("Escape");
    await page.getByRole("button", { name: "Comments", exact: true }).click();
    await expect(reply).toHaveValue("Ask about Tuesday.");
    await page.screenshot({ path: info.outputPath(`comments-${width}.png`) });
    await dialog.getByRole("button", { name: "Resolve", exact: true }).click();
    await expect(reply).toHaveValue("Pack a charger.");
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
    await expect(dialog.getByText("Test it before departure.")).toBeVisible();
  });
}
