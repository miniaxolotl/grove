import { expect, test } from "@playwright/test";
import { canonical, indexable } from "./site-fixture";

const references = [
  ["notebook", "Your Grove notebook", "Your first saved note"],
  ["client", "Agent installation", "npx @miniaxolotl/grove connect"],
  ["server", "Memory tools and API", "memory_history"],
  ["models", "Models", "embedding"],
  ["ask-tools", "Ask", "Apply"],
  ["hosted-chat", "ChatGPT", "OAuth"],
] as const;

for (const width of [1440, 320])
  test(`Ask retention disclosure stays readable at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    expect((await page.goto("/privacy"))?.status()).toBe(200);
    const disclosure = page
      .getByRole("listitem")
      .filter({ hasText: "saved chats keep their questions" });
    await disclosure.scrollIntoViewIfNeeded();
    await expect(disclosure).toBeVisible();
    await expect(disclosure).toContainText(
      "Requests expire within 15 minutes.",
    );
    await expect(disclosure).toContainText("expiry schedules cleanup");
    await expect(disclosure).toContainText(
      "Stopping a request cannot recall text already sent to a provider.",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: info.outputPath(`ask-retention-${width}.png`),
    });
  });

test.describe("public reference documents", () => {
  test.use({ javaScriptEnabled: false });
  for (const [slug, heading, content] of references) {
    test(`${slug} is served as canonical readable HTML`, async ({ page }) => {
      expect((await page.goto(`/docs/${slug}`))?.status()).toBe(200);
      await expect(page.locator("main h1")).toHaveCount(1);
      await expect(page.locator("main h1")).toContainText(heading);
      await expect(page.locator("article")).toContainText(content);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
        "href",
        `${canonical.origin}/docs/${slug}`,
      );
      await expect(page.locator('meta[name="description"]')).toHaveAttribute(
        "content",
        /\S.{30}/,
      );
      const shortcuts = page
        .getByRole("navigation", { name: "In this guide" })
        .getByRole("link");
      expect(await shortcuts.count()).toBeGreaterThan(0);
      for (const link of await shortcuts.all()) {
        const target = await link.getAttribute("href");
        expect(target).toMatch(/^#/);
        await expect(page.locator(`article ${target}`)).toHaveCount(1);
      }
      const sitemap = await page.request.get("/sitemap.xml");
      const sitemapText = await sitemap.text();
      if (indexable)
        expect(sitemapText).toContain(`${canonical.origin}/docs/${slug}</loc>`);
      else expect(sitemapText).not.toContain("<loc>");
    });
  }

  test("documentation hub is linked, and approved relative references stay on the site", async ({
    page,
  }) => {
    await page.goto("/");
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Documentation", exact: true })
      .click();
    await expect(page).toHaveURL(/\/docs$/);
    await page
      .getByRole("main")
      .getByRole("link", { name: "Agent installation", exact: true })
      .click();
    await expect(
      page.locator('article a[href="/docs/hosted-chat"]'),
    ).toBeVisible();
    await expect(
      page.locator(
        'article a[href="https://github.com/miniaxolotl/grove/blob/production/documentation/cloud-onboarding.md"]',
      ),
    ).toBeVisible();
    await page.goto("/docs/server");
    await expect(page.locator("#memory-and-notebook-tools")).toHaveCount(1);
    await expect(page.locator('article a[href="/docs/models"]')).toBeVisible();
  });

  test("public document allowlist never exposes arbitrary repository files", async ({
    request,
  }) => {
    for (const path of [
      "/docs/secrets",
      "/docs/delivery",
      "/docs/not-a-document",
    ]) {
      expect((await request.get(path)).status()).toBe(404);
    }
    const robots = await (await request.get("/robots.txt")).text();
    for (const path of ["/app", "/api", "/sign-in", "/sign-up", "/s/"]) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
    const sitemap = await (await request.get("/sitemap.xml")).text();
    expect(sitemap).not.toMatch(/<loc>[^<]*\/(?:app|api|sign-in|sign-up|s)\b/);
  });
});

test("phone readers can move from tool setup to the right guide and a notebook task by keyboard", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/install#ai-tools");
  const tab = page.getByRole("tab", { name: "OpenCode", exact: true });
  await tab.focus();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Claude web" })).toBeFocused();
  await page
    .getByRole("link", { name: "Claude web setup guide" })
    .press("Enter");
  await expect(page.locator("article #claude-web")).toBeInViewport();
  await page.locator("main summary").press("Enter");
  await page
    .getByRole("navigation", { name: "In this guide" })
    .getByRole("link", { name: "Test save and recall" })
    .press("Enter");
  await expect(page.locator("article #check-save-and-recall")).toBeInViewport();
  await page.getByRole("link", { name: /All documentation/ }).press("Enter");
  await page.getByRole("link", { name: "Save your first note" }).press("Enter");
  await expect(page.locator("article #your-first-saved-note")).toBeInViewport();
});

test("reference tables and commands stay within narrow viewports", async ({
  page,
}) => {
  expect((await page.goto("/docs/server"))?.status()).toBe(200);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 950 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("documentation social-image dimensions match the served PNG", async ({
  page,
  request,
}) => {
  await page.goto("/docs/client");
  const url = new URL(
    (await page
      .locator('meta[property="og:image"]')
      .first()
      .getAttribute("content"))!,
  );
  const response = await request.get(url.pathname + url.search);
  expect(response.status()).toBe(200);
  const png = await response.body();
  expect(png.subarray(1, 4).toString()).toBe("PNG");
  await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute(
    "content",
    String(png.readUInt32BE(16)),
  );
  await expect(
    page.locator('meta[property="og:image:height"]'),
  ).toHaveAttribute("content", String(png.readUInt32BE(20)));
});
