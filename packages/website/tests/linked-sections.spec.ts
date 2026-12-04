import { test, expect } from "@playwright/test";
import { fixture, note, handoff } from "./fixtures/workspace-fixture";
import { sectionReference } from "@lib/shared/linked-sections";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
const destination = `# Garden log\n\n[Launch notes](/app/memories/${handoff.id})`;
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
      { ...note, content: destination },
      handoff,
    ]);
    let content = "## Watering schedule\n\nWater the north bed on Fridays.";
    let version = 1;
    let removed = false;
    const sectionPath = `/api/grove/linked-sections/note/${handoff.id}`;
    await page.route(`**${sectionPath}`, (route) =>
      route.fulfill({
        json: {
          success: true,
          data: { headings: [heading], version, expiresAt: null },
        },
      }),
    );
    await page.route(`**${sectionPath}/${heading.id}`, (route) =>
      route.fulfill({
        json: {
          success: true,
          data: removed ? null : { heading, content, version, expiresAt: null },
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
    if (width === 1440) {
      version++;
      await dialog.getByRole("button", { name: "Insert section" }).click();
      await expect(dialog.getByRole("alert")).toHaveText(
        "The source changed. Review the section again.",
      );
      expect(state.records.get(note.id)?.content).toBe(destination);
    }
    await dialog.getByRole("button", { name: "Insert section" }).click();
    const expected = `${destination}\n\n${sectionReference(handoff.id, heading.id)}`;
    await expect.poll(() => state.records.get(note.id)?.content).toBe(expected);
    const destinationVersion = state.records.get(note.id)!.version;
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const quote = page.locator(".linked-section");
    await expect(quote).toContainText("on Fridays.");
    // Dropping on quoted words must target the destination's reference,
    // never paragraph offsets measured in the other note.
    await expect(quote).toHaveAttribute(
      "data-source-from",
      String(destination.length + 2),
    );
    await expect(quote.locator("[data-source-from]")).toHaveCount(0);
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
    removed = true;
    await page.clock.fastForward(60_000);
    await expect(
      page.getByText("Section unavailable.", { exact: true }),
    ).toBeVisible();
    await expect(quote).toHaveCount(0);
    expect(state.records.get(note.id)?.version).toBe(destinationVersion);
  });
}
