import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";
import { newShareToken } from "./fixtures/share-token";
import { sectionReference } from "@lib/shared/linked-sections";

const token = (letter: string) => `gsh_${letter.repeat(43)}`;
const fixture = `http://127.0.0.1:${process.env.SHARING_TEST_PORT || 4378}`;
const one = "00000000-0000-4000-a000-000000000011";
const two = "00000000-0000-4000-a000-000000000012";
const hidden = "00000000-0000-4000-a000-000000000099";

test("title-following Markdown in a public reader keeps its source fallback and makes no private preview reads", async ({
  page,
  request,
}) => {
  const shared = newShareToken();
  const privateReads: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/grove")) privateReads.push(request.url());
  });
  await request.post(`${fixture}/_fixture/${shared}`, {
    data: {
      content: `# Shared fallback\n\n[Readable source caption](/app/memories/${two} "grove:title:v1")\n\n${sectionReference(two, hidden)}`,
    },
  });
  try {
    await page.goto(`/s/${shared}`);
    await expect(
      page.getByText("Readable source caption", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Linked section", { exact: true }),
    ).toBeVisible();
    await expect(page.locator(".linked-section")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /Preview linked/ }),
    ).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect(privateReads).toEqual([]);
  } finally {
    await request.post(`${fixture}/_fixture/${shared}`, { data: {} });
  }
});

test("configured authentication stays off public readers and marketing pages", async ({
  page,
  context,
  request,
}) => {
  const identity = /clerk-isolation\.clerk\.accounts\.dev/;
  // Positive control: this build really has a configured provider on account routes.
  const account = await context.newPage();
  await account.route(identity, (route) => route.abort());
  const provider = account.waitForRequest(identity);
  await account.goto("/sign-in");
  await provider;
  await account.close();

  const requests: string[] = [];
  page.on("request", (request) => {
    if (identity.test(request.url())) requests.push(request.url());
  });
  await page.route(identity, (route) => route.abort());
  const failure = newShareToken();
  await request.post(`${fixture}/_fixture/${failure}`, {
    data: { failed: true },
  });
  try {
    for (const path of [
      `/s/${token("A")}`,
      `/s/${token("B")}`,
      `/s/${token("B")}/notes/${one}`,
      `/s/${token("Z")}`,
      `/s/${failure}`,
      "/",
      "/privacy",
    ]) {
      await page.goto(path);
      if (path === `/s/${failure}`) {
        await expect(
          page.getByRole("heading", { name: "Could not open this link" }),
        ).toBeVisible();
      }
      await page.waitForLoadState("networkidle");
      expect(requests, path).toEqual([]);
      await expect(page.locator("script[data-clerk-js-script]")).toHaveCount(0);
    }
  } finally {
    await request.post(`${fixture}/_fixture/${failure}`, { data: {} });
  }
});

test("public note is readable signed out, safe, responsive and not indexed", async ({
  page,
}, info) => {
  const privateRequests: string[] = [];
  page.on("request", (request) => {
    if (/\/api\/grove|images\.example\.test/.test(request.url()))
      privateRequests.push(request.url());
  });
  const response = await page.goto(`/s/${token("A")}`);
  expect(response!.status()).toBe(200);
  expect(response!.headers()["cache-control"]).toContain("no-store");
  expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response!.headers()["x-robots-tag"]).toContain("noindex");
  await expect(
    page.getByRole("heading", { name: "A shared idea", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Read only", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Keep the useful details.")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Next steps", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Private note", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Another shared note", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Image: Reference" }),
  ).toHaveAttribute("rel", "noreferrer noopener nofollow");
  await expect(
    page.locator(
      ".memory-markdown script, .memory-markdown input, .memory-markdown img",
    ),
  ).toHaveCount(0);
  await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
  // Short outlines show their destinations directly.
  await expect(page.locator("article").getByRole("textbox")).toHaveCount(0);
  await expect(
    page.locator('article [contenteditable="true"], article textarea'),
  ).toHaveCount(0);
  const headingSearch = page.getByRole("textbox", {
    name: "Find a heading",
    exact: true,
  });
  // Phone readers start with the outline folded, outside the accessibility tree.
  if (!(await page.locator(".shared-outline nav").isVisible()))
    await page.locator(".shared-outline > summary").click();
  await expect(headingSearch).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "Sections in this note" })
      .getByRole("link", { name: "Next steps", exact: true }),
  ).toBeVisible();
  expect(await page.title()).toBe("Shared with you · Grove");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
  expect(privateRequests).toEqual([]);
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    await page.screenshot({
      path: info.outputPath(`shared-note-${width}.png`),
      fullPage: true,
    });
  }
});

test.describe("server-rendered sharing", () => {
  test.use({ javaScriptEnabled: false });
  test("shared quotations remain nested and use space instead of frames", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const key = newShareToken();
    const response = await request.post(`${fixture}/_fixture/${key}`, {
      data: {
        title: "Library notes",
        content:
          "# Library notes\n\nRegular text.\n\n> First passage.\n>\n>> A quotation within the passage.\n\n***\n\nNext steps.",
      },
    });
    expect(response.ok()).toBe(true);
    await page.goto(`/s/${key}`);
    await expect(page.locator("article h1")).toHaveAttribute(
      "id",
      "section-library-notes",
    );
    await expect(page.locator(".shared-outline")).toHaveCount(0);
    const reader = page.locator(".memory-markdown");
    const quote = reader.locator(":scope > blockquote");
    const nested = quote.locator(":scope > blockquote");
    await expect(quote).toContainText("First passage.");
    await expect(nested).toHaveText("A quotation within the passage.");
    await expect(quote).toHaveCSS("border-inline-start-width", "0px");
    await expect(quote).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    expect((await nested.boundingBox())!.x).toBeGreaterThan(
      (await quote.boundingBox())!.x,
    );
    await expect(reader.getByRole("separator")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  });

  test("long saved headings remain complete without JavaScript", async ({
    page,
    request,
  }) => {
    const key = newShareToken();
    const heading = `${"A long heading worth keeping in full ".repeat(5)}THE_END`;
    await request.post(`${fixture}/_fixture/${key}`, {
      data: {
        title: heading.slice(0, 110),
        content: `# ${heading}\n\nSaved text remains readable.`,
      },
    });
    await page.goto(`/s/${key}`);
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Saved text remains readable.")).toBeVisible();
  });
});

test("shared notebook supports bounded navigation and protects outside references", async ({
  page,
}) => {
  const root = `/s/${token("B")}`;
  await page.goto(root);
  await expect(
    page.getByRole("heading", { name: "Ideas for autumn" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "A shared idea" }).click();
  await expect(page).toHaveURL(new RegExp(`/notes/${one}$`));
  await page
    .locator(".memory-markdown")
    .getByRole("link", { name: "Another shared note", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/notes/${two}$`));
  if (!(await page.locator(".shared-root").isVisible()))
    await page.locator(".shared-navigation summary").click();
  await page.locator(".shared-root").click();
  await page.getByRole("link", { name: "More notes" }).click();
  await expect(
    page.getByRole("link", { name: "Another shared note" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "More notes" })).toHaveCount(0);
  await page.goto(root);
  await page.getByRole("link", { name: "Reading list" }).click();
  await expect(page.getByText("No notes here.")).toBeVisible();
  const outside = await page.goto(`${root}/notes/${hidden}`);
  expect(outside!.status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "This link is unavailable" }),
  ).toBeVisible();
});

test("saved edits are live and revoked links cannot be revived by reload or history", async ({
  page,
  request,
}) => {
  const key = newShareToken();
  await request.post(`${fixture}/_fixture/${key}`, { data: {} });
  await page.goto(`/s/${key}`);
  await expect(page.getByText("Keep the useful details.")).toBeVisible();
  await request.post(`${fixture}/_fixture/${key}`, {
    data: {
      title: "A newer idea",
      content: "# A newer idea\n\nSaved changes are visible.",
    },
  });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "A newer idea" }),
  ).toBeVisible();
  await page.goto(`/s/${token("A")}`);
  await request.post(`${fixture}/_fixture/${key}`, { data: { revoked: true } });
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "This link is unavailable" }),
  ).toBeVisible();
  expect((await page.reload())!.status()).toBe(404);
  await expect(page.getByText("Saved changes are visible.")).toHaveCount(0);
});

test("missing links and temporary upstream failures have distinct recoverable states", async ({
  page,
  request,
}) => {
  expect((await page.goto(`/s/${token("Z")}`))!.status()).toBe(404);
  await expect(
    page.getByRole("heading", { name: "This link is unavailable" }),
  ).toBeVisible();
  const key = newShareToken();
  for (const failure of ["failed", "malformed", "invalidSchema"]) {
    await request.post(`${fixture}/_fixture/${key}`, {
      data: { [failure]: true },
    });
    await page.goto(`/s/${key}`);
    await expect(
      page.getByRole("heading", { name: "Could not open this link" }),
    ).toBeVisible();
    await expect(
      page.getByText("UPSTREAM_PRIVATE_CONTENT_CANARY", { exact: true }),
    ).toHaveCount(0);
  }
  await request.post(`${fixture}/_fixture/${key}`, { data: {} });
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { name: "A shared idea" }),
  ).toBeVisible();
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("/s/");
  expect(await (await request.get("/robots.txt")).text()).toContain(
    "Disallow: /s/",
  );
});
