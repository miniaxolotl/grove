import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "./telemetry-fixtures";
import { canonical, indexable } from "./site-fixture";

const siteURL = canonical.origin;

test("a guest can check writing without sending text or opening an account", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 750 });
  const text = "This is the the smple sentence.";
  const transfers: string[] = [];
  page.on("request", (request) => {
    if (
      request.url().includes("/api/grove/") ||
      request.postData()?.includes(text) ||
      decodeURI(request.url()).includes(text)
    )
      transfers.push(request.url());
  });
  await page.goto("/");
  await page.getByRole("link", { name: "Try writing checks" }).click();
  await expect(page).toHaveURL(/\/writing$/);
  const input = page.getByRole("textbox", { name: "Text to check" });
  await input.fill(text);
  await page.getByRole("button", { name: "Check writing" }).click();
  await expect(
    page.locator(".guest-writing-form > p[role='status']").last(),
  ).toHaveText("2 issues found.", { timeout: 30000 });
  await expect(
    page
      .getByRole("list", { name: "Writing suggestions" })
      .getByRole("listitem"),
  ).toHaveText([
    /“the the”\s+This word appears twice\./,
    /“smple”\s+Possible spelling mistake\./,
  ]);
  await page.screenshot({
    path: info.outputPath("guest-writing-messages.png"),
  });
  await expect(
    page.getByRole("link", { name: "Create an account", exact: true }),
  ).toHaveAttribute("href", "/sign-up");
  await expect(
    page.getByRole("link", { name: "Sign in", exact: true }),
  ).toHaveAttribute("href", "/sign-in");
  expect(transfers).toEqual([]);
  await page.reload();
  await expect(input).toHaveValue("");
});

test("serves the notebook story, signup links, and FAQ without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(baseURL!);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Your AI notebook",
  );
  await expect(
    page.getByRole("link", { name: "Start your notebook" }).first(),
  ).toHaveAttribute("href", "/sign-up");
  await expect(
    page.getByRole("heading", { name: "Learning by recall", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: "Explore an example", exact: true })
    .click();
  await expect(page).toHaveURL(/#your-library$/);
  await expect(page.locator("#your-library")).toBeInViewport();
  await page.getByText("Is my notebook private?", { exact: true }).click();
  await expect(
    page.getByText("Your notes belong to your account.", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Integrations", exact: true })
    .click();
  await expect(page).toHaveURL(/\/install$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Set up Grove",
  );
  await expect(
    page.getByLabel("OpenCode connection command", { exact: true }),
  ).toContainText("grove connect opencode");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Pricing", exact: true })
    .click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Free and Pro",
  );
  await expect(
    page.getByRole("article", { name: "Free", exact: true }),
  ).toContainText("$0");
  await expect(
    page.getByRole("article", { name: "Pro", exact: true }),
  ).toContainText("$19.99");
  await expect(
    page.getByRole("article", { name: "Pro", exact: true }),
  ).toContainText("$159");
  await expect(page.getByRole("table")).toContainText("150,000 / month");
  await expect(page.getByRole("table")).toContainText("8 hours / month");
  await expect(page.getByRole("table")).toContainText("AI rewrites");
  await expect(page.getByRole("table")).toContainText("1,000 / month");
  await expect(page.getByText("What do writing limits cover?")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Create a free account" }),
  ).toHaveAttribute("href", "/sign-up");
  await expect(
    page.getByRole("article", { name: "Pro", exact: true }),
  ).toContainText("Pro purchases and trials are unavailable here");
  await expect(
    page.getByRole("link", { name: "View billing options" }),
  ).toHaveCount(0);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${siteURL}/pricing`,
  );
  await page.goto(baseURL!);
  await page.getByRole("link", { name: "Start your notebook" }).first().click();
  await expect(page).toHaveURL(/\/sign-up$/);
  await context.close();
});

test("hero notebook switches between complete sample notes and their cited answers", async ({
  page,
}) => {
  await page.goto("/");
  const notebook = page.getByRole("figure", {
    name: "Example notebook with saved notes and source-linked answers",
  });
  await notebook
    .getByRole("button", { name: "A small newsletter", exact: true })
    .click();
  await expect(
    notebook.getByRole("heading", { name: "The first issue", exact: true }),
  ).toBeVisible();
  await expect(notebook).toContainText("Monthly, not weekly");
  const source = notebook.getByRole("link", {
    name: "View source: The first issue",
  });
  await source.click();
  await expect(page).toHaveURL(/#hero-note-newsletter$/);
  await notebook
    .getByRole("button", { name: "The long weekend", exact: true })
    .click();
  await expect(notebook).toContainText("10:30");
  await expect(
    page.locator(".library-window, .demo-shell, .agent-terminal"),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "More notebook examples" }).click();
  await expect(page).toHaveURL(/\/examples$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Notebook examples",
  );
});

test("Ask Grove examples, comparison and source notes work with keyboard navigation", async ({
  page,
}) => {
  await page.goto("/examples");
  await page.getByRole("tab", { name: "Travel plans" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("tab", { name: "Everyday preferences" }),
  ).toBeFocused();
  await expect(
    page.getByRole("tab", { name: "Everyday preferences" }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("tabpanel", { name: "Everyday preferences" }),
  ).toContainText("Something vegetarian, made in one pan");
  await page
    .getByRole("button", { name: "No saved note", exact: true })
    .click();
  await expect(
    page.getByRole("tabpanel", { name: "Everyday preferences" }),
  ).toContainText("No saved note about your dinner preferences yet.");
  await page.getByRole("button", { name: "With a note", exact: true }).click();
  await expect(
    page.getByRole("tabpanel", { name: "Everyday preferences" }),
  ).toContainText("Something vegetarian, made in one pan");
  await page
    .getByRole("link", { name: "View note: 1. Weeknight dinners" })
    .focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#example-note-preferences$/);
  await expect(page.locator("#example-note-preferences")).toBeInViewport();
});

test("mobile setup links lead to the browser extension and AI tools", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto("/install");
  const options = page.getByRole("navigation", { name: "Setup options" });
  const extension = options.getByRole("link", {
    name: "Browser extension setup",
  });
  await expect(extension).toBeInViewport({ ratio: 1 });
  await extension.press("Enter");
  await expect(page).toHaveURL(/#browser-extension$/);
  await expect(
    page.getByRole("heading", { name: "Browser extension", exact: true }),
  ).toBeInViewport();
  await expect(
    page
      .getByRole("list", { name: "Browser extension stores" })
      .getByRole("link"),
  ).toHaveCount(3);
  await page
    .getByText("Advanced: install a local package", { exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Extension setup guide" }),
  ).toHaveAttribute("href", /documentation\/browser-extension\.md$/);
  await options.getByRole("link", { name: "AI tool setup" }).click();
  await expect(page).toHaveURL(/#ai-tools$/);
  await expect(
    page.getByRole("tab", { name: "OpenCode", exact: true }),
  ).toBeInViewport();
});

test("Cloud setup selects the right agent and keeps self-hosting on its own page", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/install");
  for (const [label, client] of [
    ["OpenCode", "opencode"],
    ["Claude Code", "claude"],
    ["Codex", "codex"],
  ]) {
    await page.getByRole("tab", { name: label, exact: true }).click();
    await expect(
      page.getByLabel(`${label} connection command`, { exact: true }),
    ).toHaveText(`npx @miniaxolotl/grove connect ${client}`);
    await page
      .getByRole("button", {
        name: `Copy ${label} connection command`,
        exact: true,
      })
      .click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      `npx @miniaxolotl/grove connect ${client}`,
    );
  }
  await expect(
    page.getByText("docker compose up -d", { exact: false }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "Other MCP clients" }).click();
  await expect(
    page.getByLabel("Streamable HTTP endpoint", { exact: true }),
  ).toHaveText("https://api.grovenote.app/mcp");
  await page.getByRole("link", { name: "Install Grove Open Source" }).click();
  await expect(page).toHaveURL(/\/self-host$/);
  await expect(
    page.getByLabel("Self-hosted Docker setup", { exact: true }),
  ).toContainText("docker compose up -d");
  await expect(
    page.getByLabel("Connect to your server", { exact: true }),
  ).toContainText("--url https://grove-api.example.com");
  await page.goto("/install");
  await page.getByRole("tab", { name: "Claude Code", exact: true }).click();
  await page.goto("/");
  await page
    .getByRole("main")
    .getByRole("link", { name: "Connect your AI tools", exact: true })
    .click();
  await expect(page).toHaveURL(/\/install$/);
  await expect(
    page.getByRole("tab", { name: "Claude Code", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByLabel("Claude Code connection command", { exact: true }),
  ).toContainText("grove connect claude");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage full", "QuotaExceededError");
    };
  });
  await page.getByRole("tab", { name: "Codex", exact: true }).click();
  await expect(
    page.getByLabel("Codex connection command", { exact: true }),
  ).toContainText("grove connect codex");
});

test("the public library preview supports keyboard exploration without account mutations", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/grove/")) requests.push(request.url());
  });
  await page.goto("/examples");
  await page.getByRole("tab", { name: "Notes", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    page.getByRole("tab", { name: "By date", exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("tabpanel", { name: "By date", exact: true }),
  ).toContainText("A small win");
  await page.keyboard.press("End");
  const graph = page.getByRole("region", { name: "Sample linked notes graph" });
  await expect(graph).toContainText("8 sample notes · 8 connections");
  await expect(graph.locator(".react-flow__node")).toHaveCount(8);
  const garden = graph.locator(
    '.react-flow__node[data-id="00000000-0000-4000-a000-000000000001"]',
  );
  await garden.focus();
  await page.keyboard.press("Space");
  await expect(graph.locator(".sample-note-page:not([inert])")).toContainText(
    "A tiny balcony garden",
  );
  await graph
    .getByRole("button", { name: "Fresh herbs for dinner", exact: true })
    .click();
  await expect(graph.locator(".sample-note-page:not([inert])")).toContainText(
    "Use the first mint leaves",
  );
  await expect(
    graph.getByRole("button", { name: "Show note titles" }),
  ).toHaveAttribute("aria-pressed", "false");
  await graph.getByRole("button", { name: "Show note titles" }).click();
  await expect(
    graph.getByRole("button", { name: "Show note titles" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: "Graph", exact: true }).focus();
  await page.keyboard.press("Home");
  await expect(
    page.getByRole("tabpanel", { name: "Notes", exact: true }),
  ).toContainText("A tiny balcony garden");
  expect(requests).toEqual([]);
});

test("sharing copies the canonical URL and offers a fallback when clipboard is unavailable", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Share Grove" }).click();
  await expect(page.getByRole("button", { name: "Link copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    siteURL,
  );

  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    }),
  );
  await page.getByRole("button", { name: "Link copied" }).click();
  await expect(
    page.getByRole("textbox", { name: "Grove link to share" }),
  ).toHaveValue(siteURL);
  await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Share Grove" })).toBeFocused();

  for (const platform of ["X", "LinkedIn", "Bluesky"]) {
    const href = await page
      .getByRole("link", {
        name: `Share Grove on ${platform} (opens a new tab)`,
        exact: true,
      })
      .getAttribute("href");
    expect(decodeURIComponent(href!)).toContain(siteURL);
  }
});

test("native sharing cancellation is quiet and clipboard failure remains usable", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      value: async () => {
        throw new DOMException("Cancelled", "AbortError");
      },
    });
    Object.defineProperty(navigator, "clipboard", { value: undefined });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Share Grove" }).click();
  await expect(
    page.getByRole("textbox", { name: "Grove link to share" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Share Grove" })).toBeEnabled();
  await page.goto("/install");
  await page
    .getByRole("button", {
      name: "Copy OpenCode connection command",
      exact: true,
    })
    .click();
  await expect(
    page.getByText("Select the text below to copy manually."),
  ).toBeVisible();
});

test("social metadata, crawler routes, and generated images are usable", async ({
  page,
  request,
}) => {
  await page.goto("/");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    siteURL,
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    "content",
    "summary_large_image",
  );
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    "Grove | Your AI notebook",
  );
  const schema = JSON.parse(
    (await page.locator('script[type="application/ld+json"]').textContent())!,
  );
  const application = schema["@graph"].find(
    (item: { "@type": string }) => item["@type"] === "SoftwareApplication",
  );
  expect(application.applicationCategory).toBe("ProductivityApplication");
  expect(application.installUrl).toBe(`${siteURL}/sign-up`);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    "content",
    "Keep notes, PDFs and short recordings together. Ask questions, check the linked notes and listen back. Start free with Grove.",
  );

  const image = await request.get("/opengraph-image");
  expect(image.ok()).toBe(true);
  expect(image.headers()["content-type"]).toContain("image/png");
  const png = await image.body();
  expect(png.readUInt32BE(16)).toBe(1200);
  expect(png.readUInt32BE(20)).toBe(630);
  expect((await request.get("/apple-icon")).ok()).toBe(true);
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.ok()).toBe(true);
  const sitemapText = await sitemap.text();
  if (indexable) {
    expect(sitemapText).toContain(`${siteURL}/install</loc>`);
    expect(sitemapText).toContain(`${siteURL}/examples</loc>`);
  } else expect(sitemapText).not.toContain("<loc>");
  expect(await (await request.get("/robots.txt")).text()).toContain(
    `${siteURL}/sitemap.xml`,
  );

  await page.goto("/install");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${siteURL}/install`,
  );
  expect((await request.get("/a-page-that-does-not-exist")).status()).toBe(404);
});

test("mobile navigation keeps account access available and dismisses on focus exit and resize", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/privacy");
  const navigation = page.getByRole("navigation", {
    name: "Mobile navigation",
  });
  const account = page
    .getByRole("banner")
    .getByRole("link", { name: "Your Grove" });
  await expect(account).toBeInViewport();
  await expect(account).toHaveAttribute("href", "/app");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    navigation.getByRole("link", { name: "Integrations", exact: true }),
  ).toHaveAttribute("href", "/install");
  await page.keyboard.press("Shift+Tab");
  await expect(navigation).not.toBeVisible();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.setViewportSize({ width: 320, height: 900 });
  await expect(navigation).not.toBeVisible();
});

test.describe("mobile menu before JavaScript", () => {
  test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 740 } });
  test("open setup from the menu", async ({ page }) => {
    await page.goto("/privacy");
    await page.getByRole("button", { name: "Open navigation" }).press("Enter");
    await page
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("link", { name: "Integrations" })
      .click();
    await expect(page).toHaveURL(/\/install$/);
  });
});

test("mobile navigation and layouts work at narrow and wide widths", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByRole("navigation", { name: "Mobile navigation" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Open navigation" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("navigation", { name: "Mobile navigation" })
    .getByRole("link", { name: "Features", exact: true })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Mobile navigation" }),
  ).toBeHidden();
  await expect(page).toHaveURL(/#features$/);

  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});

test("key pages meet automated accessibility checks and render without browser errors", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const path of ["/", "/examples", "/install"]) {
    await page.goto(path);
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      result.violations.map(({ id, nodes }) => ({
        id,
        nodes: nodes.map(({ target, failureSummary }) => ({
          target,
          failureSummary,
        })),
      })),
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});
