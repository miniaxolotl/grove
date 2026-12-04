import { test, expect } from "@playwright/test";
import { fixture, note, handoff } from "./fixtures/workspace-fixture";
import { sectionReference } from "@lib/shared/linked-sections";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
const heading = {
  id: "00000000-0000-4000-a000-000000000093",
  title: "Watering schedule",
  level: 2,
  anchor: "section-watering-schedule",
};
for (const width of [1440, 390, 320]) {
  test(`insert and refresh a live section without rewriting the destination at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
    await page.clock.install();
    const state = await fixture(page, [
      { ...note, content: "# Garden log" },
      handoff,
    ]);
    let content = "## Watering schedule\n\nWater the north bed on Fridays.";
    let version = 1;
    await page.route("**/api/grove/linked-sections/**", (route) =>
      route.fulfill({
        json: {
          success: true,
          data: route.request().url().endsWith(heading.id)
            ? { heading, content, version, expiresAt: null }
            : { headings: [heading], version, expiresAt: null },
        },
      }),
    );
    await page.goto(`${base}/app/memories/${note.id}?mode=edit`);
    const editor = page.getByRole("textbox", {
      name: "What should stay with you?",
    });
    await editor.focus();
    await editor.press("Control+End");
    if (
      !(await page
        .getByRole("button", { name: "Link a section", exact: true })
        .isVisible())
    )
      await page
        .getByRole("button", { name: "Formatting", exact: true })
        .click();
    await page
      .getByRole("button", { name: "Link a section", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Link a section" });
    await dialog.getByRole("button", { name: "Launch checklist" }).click();
    await dialog
      .getByRole("combobox", { name: "Section", exact: true })
      .selectOption(heading.id);
    await expect(dialog).toContainText("on Fridays.");
    await page.screenshot({
      path: info.outputPath(`section-picker-${width}.png`),
    });
    await dialog.getByRole("button", { name: "Insert section" }).click();
    const expected = `# Garden log\n\n${sectionReference(handoff.id, heading.id)}`;
    await expect.poll(() => state.records.get(note.id)?.content).toBe(expected);
    const destinationVersion = state.records.get(note.id)!.version;
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const quote = page.locator(".linked-section");
    await expect(quote).toContainText("on Fridays.");
    content = content.replace("Fridays", "Mondays");
    version++;
    await page.clock.fastForward(60_000);
    await expect(quote).toContainText("on Mondays.");
    await expect(
      quote.getByRole("link", { name: "Open source section" }),
    ).toHaveAttribute(
      "href",
      `/app/memories/${handoff.id}#section-watering-schedule`,
    );
    expect(state.records.get(note.id)?.version).toBe(destinationVersion);
    expect(state.records.get(note.id)?.content).toBe(expected);
    await page.screenshot({
      path: info.outputPath(`section-reader-${width}.png`),
    });
  });
}
