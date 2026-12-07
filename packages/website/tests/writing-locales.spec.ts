import { test, expect } from "@playwright/test";
import { fixture } from "./fixtures/workspace-fixture";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { galleryDirectory } from "./fixtures/gallery";

async function capture(
  page: import("@playwright/test").Page,
  name: string,
  settings = false,
) {
  const directory = process.env.CAPTURE_WRITING_LANGUAGES
    ? galleryDirectory("writing-languages")
    : test.info().outputDir;
  const decline = page.getByRole("button", { name: "No thanks", exact: true });
  if (await decline.isVisible()) {
    await decline.click();
    await expect(decline).toBeHidden();
  }
  await mkdir(directory, { recursive: true });
  await page
    .locator(settings ? ".writing-preferences-panel" : ".guest-writing-form")
    .screenshot({ path: join(directory, name) });
}

async function checkGuestWriting(page: import("@playwright/test").Page) {
  const check = page.getByRole("button", {
    name: "Check writing",
    exact: true,
  });
  await check.click();
  // A cold regional WASM worker can still be loading after the default 5s
  // assertion window. Await its actual completion within the test's 30s budget.
  await expect(check).toBeEnabled({ timeout: 30000 });
}

test("guest regional spelling persists, stays manual and preserves the draft", async ({
  page,
}) => {
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/writing");
  const text = page.getByRole("textbox", { name: "Text to check" });
  await text.fill("L’ordinateur est prêt.");
  await page.getByLabel("Writing language", { exact: true }).selectOption("fr");
  await page.getByLabel("Region", { exact: true }).selectOption("fr-CA");
  await expect(text).toHaveValue("L’ordinateur est prêt.");
  await checkGuestWriting(page);
  await expect(
    page.getByText("No spelling issues found.", { exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Region", { exact: true })).toHaveValue("fr-CA");
  await text.fill("Die Strasse ist lang.");
  await page.getByLabel("Writing language", { exact: true }).selectOption("de");
  await page.getByLabel("Region", { exact: true }).selectOption("de-CH");
  await checkGuestWriting(page);
  await expect(
    page.getByText("No spelling issues found.", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Writing language", { exact: true }).selectOption("fr");
  await expect(page.getByLabel("Region", { exact: true })).toHaveValue("fr-CA");
});

test("writing settings keep language words and opt-outs across tabs", async ({
  page,
  context,
}) => {
  const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
  await fixture(page);
  await page.route("**/api/grove/admin", (route) =>
    route.fulfill({ json: { success: true, data: { role: "member" } } }),
  );
  await page.goto(`${base}/app/settings`);
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("checkbox", { name: "Spelling", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "Spelling", exact: true }),
  ).not.toBeChecked();
  await page.getByLabel("Writing language", { exact: true }).selectOption("fr");
  await page.getByLabel("Region", { exact: true }).selectOption("fr-CA");
  await expect(
    page.getByRole("checkbox", { name: "Spelling", exact: true }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("heading", { name: "Grammar rules" }),
  ).toBeVisible();
  const word = page.getByRole("textbox", {
    name: "Add a word to the dictionary",
  });
  await expect(
    page.getByRole("button", { name: "Add word", exact: true }),
  ).toBeDisabled();
  await word.fill("Orvetbrand");
  await word.press("Enter");
  await expect(page.getByText("Orvetbrand", { exact: true })).toBeVisible();
  await word.fill("Orvetbrand");
  await word.press("Enter");
  await expect(word).toHaveAccessibleDescription(
    "That word is already in your dictionary.",
  );
  await word.fill("");
  const other = await context.newPage();
  await fixture(other);
  await other.route("**/api/grove/admin", (route) =>
    route.fulfill({ json: { success: true, data: { role: "member" } } }),
  );
  await other.goto(`${base}/app/settings`);
  await expect(other.getByLabel("Region", { exact: true })).toHaveValue(
    "fr-CA",
  );
  await other
    .getByRole("checkbox", { name: "Writing assistance", exact: true })
    .click();
  await expect(
    page.getByRole("checkbox", { name: "Writing assistance", exact: true }),
  ).not.toBeChecked();
  const rule = page
    .getByRole("group", { name: "Grammar rules" })
    .getByRole("checkbox")
    .first();
  await expect(rule).toBeVisible();
  await expect(rule).toBeDisabled();
  await page.getByLabel("Writing language", { exact: true }).selectOption("de");
  await page.getByLabel("Region", { exact: true }).selectOption("de-CH");
  await expect(other.getByLabel("Region", { exact: true })).toHaveValue(
    "de-CH",
  );
  await expect(page.getByText("Orvetbrand", { exact: true })).toHaveCount(0);
  await page.getByLabel("Writing language", { exact: true }).selectOption("fr");
  await expect(page.getByLabel("Region", { exact: true })).toHaveValue("fr-CA");
  await expect(page.getByText("Orvetbrand", { exact: true })).toBeVisible();
  await expect(
    other.getByRole("checkbox", { name: "Writing assistance", exact: true }),
  ).not.toBeChecked();
  await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("writing-languages-320.png"),
    fullPage: true,
  });
  await other.close();
});

test("long dictionary entries leave their actions inside the settings pane", async ({
  page,
}, info) => {
  const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
  await fixture(page);
  await page.route("**/api/grove/admin", (route) =>
    route.fulfill({ json: { success: true, data: { role: "member" } } }),
  );
  await page.goto(`${base}/app/settings`);
  const word = "Interdisciplinary".repeat(3);
  await page
    .getByRole("textbox", { name: "Add a word to the dictionary" })
    .fill(word);
  await page.getByRole("button", { name: "Add word", exact: true }).click();
  const row = page.locator(".grove-writing-words li").first();
  await expect(row).toBeVisible();
  for (const width of [1440, 748, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await row.scrollIntoViewIfNeeded();
    const fits = await row.evaluate(
      (element) =>
        element.querySelector("button")!.getBoundingClientRect().right <=
        element.closest(".settings-page")!.getBoundingClientRect().right,
    );
    expect(fits, `Remove fits at ${width}px`).toBe(true);
  }
  await page
    .locator(".writing-secondary")
    .screenshot({ path: info.outputPath("dictionary-320.png") });
});

test("blocked persistence retains the selected language in this tab and says so", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = function () {
      throw new DOMException("Synthetic quota", "QuotaExceededError");
    };
  });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/writing");
  await page.getByLabel("Writing language", { exact: true }).selectOption("fr");
  await expect(page.getByLabel("Region", { exact: true })).toHaveValue("fr-FR");
  await expect(page.getByText(/Changes apply in this tab only/)).toBeVisible();
  await page
    .getByRole("textbox", { name: "Text to check" })
    .fill("L’ordinateur est prêt.");
  await checkGuestWriting(page);
  await expect(
    page.getByText("No spelling issues found.", { exact: true }),
  ).toBeVisible();
});

for (const [width, colorScheme] of [
  [1440, "light"],
  [390, "dark"],
  [320, "light"],
] as const) {
  test(`regional controls stay usable at ${width}px with ${colorScheme} system preference`, async ({
    page,
  }) => {
    const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await fixture(page);
    await page.route("**/api/grove/admin", (route) =>
      route.fulfill({ json: { success: true, data: { role: "member" } } }),
    );
    await page.goto(`${base}/app/settings`);
    page.on("dialog", (dialog) => dialog.accept());
    await page
      .getByLabel("Writing language", { exact: true })
      .selectOption("de");
    await page.getByLabel("Region", { exact: true }).selectOption("de-CH");
    await expect(
      page.getByRole("checkbox", {
        name: "Grammar (enhanced only)",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await capture(
      page,
      `settings-${width}-${colorScheme}-preference.png`,
      true,
    );
  });
}

test("guest regional result has an accurate spelling-only label", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/writing");
  await page.getByLabel("Writing language", { exact: true }).selectOption("fr");
  await page.getByLabel("Region", { exact: true }).selectOption("fr-CA");
  await page
    .getByRole("textbox", { name: "Text to check" })
    .fill("L’ordinnateur est prêt. GitHub et Shopify sont ici.");
  await checkGuestWriting(page);
  await expect(
    page.getByRole("list", { name: "Writing suggestions" }),
  ).toContainText("ordinnateur");
  await capture(page, "guest-french-canada-1440.png");
});
