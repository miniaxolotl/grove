import { expect, test } from "@playwright/test";
import { fixture, note } from "./fixtures/workspace-fixture";

for (const width of [1440, 390, 320]) {
  test(`private outline reserves space for heading text at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const title = "How to read the field notebook before the next visit";
    await fixture(page, [
      { ...note, content: `# ${title}\n\n## Route map\n\nNotes` },
    ]);
    await page.goto(
      `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}/app/memories/${note.id}`,
    );
    await page
      .getByRole("button", { name: "Note outline", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Note outline" });
    const search = dialog.getByRole("textbox", { name: "Find a heading" });
    const row = dialog.getByRole("button", { name: title, exact: true });
    const copy = dialog
      .getByRole("button", { name: "Copy section link" })
      .first();
    const headingWidth = (await row.boundingBox())!.width;
    const iconWidth = (await copy.boundingBox())!.width;
    await dialog.screenshot({
      path: test.info().outputPath("private-outline.png"),
    });
    expect(headingWidth).toBeGreaterThan(3 * iconWidth);
    expect((await search.boundingBox())!.width).toBeGreaterThan(3 * iconWidth);
    expect(
      await dialog
        .locator(".inspector-body")
        .evaluate((e) => e.scrollWidth <= e.clientWidth),
    ).toBe(true);
    await search.fill("Route");
    await search.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole("heading", { name: "Route map", exact: true }),
    ).toBeFocused();
  });
}
