import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const token = `gsh_${"C".repeat(43)}`;
const root = `/s/${token}`;
const one = "00000000-0000-4000-a000-000000000011";
const two = "00000000-0000-4000-a000-000000000012";
const fixture = `http://127.0.0.1:${process.env.SHARING_TEST_PORT || 4378}`;

test("shared media and tables can use the reader width while prose stays readable", async ({
  page,
  request,
}) => {
  const share = `gsh_${"W".repeat(43)}`;
  const image = "00000000-0000-4000-a000-000000000013";
  await request.post(`${fixture}/_fixture/${share}`, {
    data: {
      content: `## Garden plan\n\nNotes from the garden.\n\n![Planting plan](grove-media:${image})\n\n| Bed | Crop |\n| --- | --- |\n| A | Beans |`,
    },
  });
  try {
    await page.route(`**/media/${image}*`, (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="160"/>',
      }),
    );
    for (const width of [1920, 1140, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/s/${share}`);
      const article = page.getByRole("article");
      const table = article.getByRole("table");
      const plan = article.getByRole("img", { name: "Planting plan" });
      await expect(plan).toHaveJSProperty("naturalWidth", 2400);
      const reader = (await article.boundingBox())!;
      expect
        .soft((await plan.boundingBox())!.width)
        .toBeCloseTo(reader.width, 0);
      expect((await table.boundingBox())!.width).toBeCloseTo(reader.width, 0);
      if (width === 1920) {
        expect(
          (await article.getByText("Notes from the garden.").boundingBox())!
            .width,
        ).toBeLessThan(reader.width);
      }
      if (width < 1180) {
        const outline = (await page.locator(".shared-outline").boundingBox())!;
        expect
          .soft(outline.y + outline.height)
          .toBeLessThanOrEqual(reader.y + 1);
      }
    }
  } finally {
    await request.post(`${fixture}/_fixture/${share}`, { data: {} });
  }
});

test("shared recordings retain native playback without JavaScript", async ({
  browser,
  request,
  baseURL,
}) => {
  const share = `gsh_${"R".repeat(43)}`;
  const recording = "00000000-0000-4000-a000-000000000013";
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  });
  try {
    await request.post(`${fixture}/_fixture/${share}`, {
      data: { content: `[Field recording](grove-media:${recording})` },
    });
    const page = await context.newPage();
    await page.goto(`/s/${share}`);
    const audio = page
      .getByRole("group", { name: "Recording playback" })
      .locator("audio");
    await expect(audio).toBeVisible();
    await expect(audio).toHaveJSProperty("controls", true);
    await expect(audio).toHaveAttribute(
      "src",
      `/s/${share}/notes/${one}/media/${recording}`,
    );
    await expect(
      page.getByRole("button", { name: /transcript|read aloud/i }),
    ).toHaveCount(0);
  } finally {
    await context.close();
    await request.post(`${fixture}/_fixture/${share}`, { data: {} });
  }
});

test("shared reading hierarchy handles long nested headings and notebook navigation", async ({
  page,
  request,
}, info) => {
  const share = `gsh_${"E".repeat(43)}`;
  const title = "Field notes: a shared guide to the winter garden";
  await request.post(`${fixture}/_fixture/${share}`, {
    data: {
      notebook: true,
      title,
      content: `# ${title}\n\nA practical guide for the next growing season. Keep observations together so everyone can build on them.\n\n## Planning the beds\n\nStart with what thrived last year.\n\n### What the soil samples tell us about the next planting\n\nCompare the beds before making changes.\n\n### Choosing plants for a sheltered corner of the garden\n\nLeave room for the slower growers.\n\n## A checklist for the first cold week\n\n- Check the water supply\n- Protect the young plants\n\n## Questions to bring to our next visit\n\nWrite down what needs another look.`,
    },
  });
  try {
    for (const width of [1440, 1280, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/s/${share}/notes/${one}`);
      await expect(page.locator("article h1")).toHaveText(title);
      const outline = page.locator(".shared-outline");
      if (width < 1180) await outline.locator("summary").click();
      const search = outline.getByRole("textbox", { name: "Find a heading" });
      await search.focus();
      await expect(search).toBeFocused();
      const ring = await search.evaluate((input) => {
        const field = input.closest(".app-search")!;
        const style = getComputedStyle(field);
        return {
          style: style.outlineStyle,
          width: parseFloat(style.outlineWidth),
          offset: parseFloat(style.outlineOffset),
        };
      });
      expect(ring.style).toBe("solid");
      expect(ring.width).toBeGreaterThanOrEqual(2);
      expect(ring.offset + ring.width).toBeLessThanOrEqual(0);
      await page.screenshot({
        path: info.outputPath(`reader-note-${width}.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await outline
        .getByRole("textbox", { name: "Find a heading" })
        .fill("soil");
      await expect(outline.getByRole("link")).toHaveCount(1);
      await outline
        .getByRole("textbox", { name: "Find a heading" })
        .press("Enter");
      await expect(
        page.getByRole("heading", {
          name: "What the soil samples tell us about the next planting",
          exact: true,
        }),
      ).toBeFocused();
      await expect(page).toHaveURL(/#section-what-the-soil-samples/);
      await page.goto(`/s/${share}`);
      await expect(page.locator("article h1")).toHaveText("Ideas for autumn");
      await page.screenshot({
        path: info.outputPath(`reader-notebook-${width}.png`),
        fullPage: true,
      });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  } finally {
    await request.post(`${fixture}/_fixture/${share}`, { data: {} });
  }
});

test("the outline shortcut focuses a lone heading directly", async ({
  page,
  request,
}) => {
  const share = `gsh_${"U".repeat(43)}`;
  const title = "Winter garden";
  await request.post(`${fixture}/_fixture/${share}`, {
    data: {
      notebook: true,
      title,
      content: `# ${title}\n\nLeave the mulch in place.`,
    },
  });
  try {
    await page.goto(`/s/${share}/notes/${one}`);
    await expect(page.locator("article h1")).toHaveText(title);
    await page.keyboard.press("Control+Alt+o");
    const outline = page.locator(".shared-outline");
    await expect(outline.getByRole("textbox")).toHaveCount(0);
    const section = outline.getByRole("link", { name: title });
    await expect(section).toBeFocused();
    await section.press("Enter");
    await expect(page).toHaveURL(/#section-winter-garden$/);
  } finally {
    await request.post(`${fixture}/_fixture/${share}`, { data: {} });
  }
});

test("cold nested note supports intent preload, live validation and history without a document request", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${root}/notes/${one}`);
  await expect(
    page.getByRole("heading", { name: "A shared idea", exact: true }),
  ).toBeVisible();
  const documentRequests: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      documentRequests.push(request.url());
  });
  const link = page.locator(".shared-next-note");
  const warmed = page.waitForResponse(
    (response) => response.url().endsWith("/read") && response.status() === 200,
  );
  await link.hover();
  const warm = await (await warmed).json();
  expect(warm.state.data.note.id).toBe(two);
  const activated = page.waitForResponse(
    (response) =>
      response.url().endsWith("/read") &&
      response.request().postDataJSON().validator,
  );
  await link.click();
  const activation = await (await activated).json();
  expect(activation.unchanged).toBe(true);
  expect(Buffer.byteLength(JSON.stringify(activation))).toBeLessThan(
    Buffer.byteLength(JSON.stringify(warm)),
  );
  await test.info().attach("preload-transfer", {
    contentType: "application/json",
    body: JSON.stringify({
      preloadedBytes: Buffer.byteLength(JSON.stringify(warm)),
      activationBytes: Buffer.byteLength(JSON.stringify(activation)),
    }),
  });
  await expect(page.locator("article h1")).toHaveText("Another shared note");
  await page.goBack();
  await expect(page.locator("article h1")).toHaveText("A shared idea");
  expect(documentRequests).toEqual([]);
});

test("search and section shortcuts use the workspace bindings", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${root}/notes/${one}`);
  const dialog = page.getByRole("dialog", { name: "Find a note" });
  // Confirm the enhanced reader is interactive before testing a document-level
  // shortcut, which cannot be replayed when pressed before hydration.
  await page.getByRole("button", { name: "Find a note", exact: true }).click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("combobox").fill("Another");
  await expect(dialog.getByRole("option")).toHaveCount(1);
  expect(
    (await new AxeBuilder({ page }).include("dialog[open]").analyze())
      .violations,
  ).toEqual([]);
  if (process.env.CAPTURE_READER)
    await page.screenshot({
      path: "../../documentation/design/screenshots/shared-readers/navigation-search-390.png",
    });
  await page.keyboard.press("Enter");
  await expect(page.locator("article h1")).toHaveText("Another shared note");
  await page.evaluate(() => {
    const frames: FrameRequestCallback[] = [];
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      original(() => frames.push(callback));
    Reflect.defineProperty(window, "readerFrameCount", {
      get: () => frames.length,
    });
    Reflect.set(window, "releaseReaderFrames", () => {
      window.requestAnimationFrame = original;
      for (const callback of frames) callback(performance.now());
    });
  });
  await page.goBack();
  await expect(page.locator("article h1")).toHaveText("A shared idea");
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "readerFrameCount")))
    .toBeGreaterThan(0);
  await page.keyboard.press("Control+Alt+o");
  await expect(
    page.getByRole("textbox", { name: "Find a heading" }),
  ).toBeFocused();
  // A delayed history-restoration frame must not override the newer shortcut.
  await page.evaluate(() => Reflect.get(window, "releaseReaderFrames")());
  await expect(
    page.getByRole("textbox", { name: "Find a heading" }),
  ).toBeFocused();
  await page.getByRole("link", { name: /Next steps/ }).click();
  await expect(page).toHaveURL(/#section-next-steps$/);
  await expect(page.getByRole("heading", { name: "Next steps" })).toBeFocused();
});

test("reader layout fits phones and supports no-JavaScript section navigation", async ({
  browser,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${root}/notes/${one}`);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const audit = await new AxeBuilder({ page }).analyze();
  expect(audit.violations).toEqual([]);
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const plain = await context.newPage();
  await plain.goto(`${root}/notes/${one}`);
  await plain.locator(".shared-outline summary").click();
  await plain.getByRole("link", { name: /Next steps/ }).click();
  await expect(plain).toHaveURL(/#section-next-steps$/);
  await context.close();
});

test("reader states fit desktop, tablet and narrow phone widths", async ({
  page,
}) => {
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${root}/notes/${one}`);
    await expect(page.locator("article h1")).toHaveText("A shared idea");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    if (process.env.CAPTURE_READER)
      await page.screenshot({
        path: `../../documentation/design/screenshots/shared-readers/navigation-note-${width}.png`,
        fullPage: true,
      });
    if (process.env.CAPTURE_READER && [1440, 390].includes(width)) {
      await page.goto(root);
      await expect(page.locator("article h1")).toHaveText("Ideas for autumn");
      await page.screenshot({
        path: `../../documentation/design/screenshots/shared-readers/navigation-notebook-${width}.png`,
        fullPage: true,
      });
    }
  }
});

test("landscape notebook navigation reveals the note and Back restores contents", async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto(`${root}/notes/${one}`);
  const contents = page.locator(".shared-navigation");
  await contents.locator("summary").click();
  await contents.getByRole("link", { name: "More notes" }).click();
  await contents.getByRole("link", { name: "Another shared note" }).click();
  await expect(page.locator("article h1")).toHaveText("Another shared note");
  await expect(contents).not.toHaveAttribute("open", "");
  await expect(page.locator("article h1")).toBeInViewport();
  await page.goBack();
  await expect(page.locator("article h1")).toHaveText("A shared idea");
  await expect(contents).toHaveAttribute("open", "");
});

test("shared search keeps the field in place as touch results arrive", async ({
  browser,
  baseURL,
}, info) => {
  const context = await browser.newContext({
    baseURL,
    isMobile: true,
    hasTouch: true,
    viewport: { width: 320, height: 568 },
  });
  try {
    const page = await context.newPage();
    await page.goto(`${root}/notes/${one}`);
    await page.getByRole("button", { name: "Find a note" }).tap();
    const dialog = page.getByRole("dialog", { name: "Find a note" });
    const field = dialog.getByRole("combobox");
    await expect(field).toBeFocused();
    expect((await dialog.boundingBox())!.height).toBeLessThan(120);
    const top = (await field.boundingBox())!.y;
    await field.fill("Another");
    const result = dialog.getByRole("option", { name: /Another shared note/ });
    await expect(result).toBeInViewport({ ratio: 1 });
    expect((await field.boundingBox())!.y).toBeCloseTo(top, 0);
    await page.route("**/read", async (route) => {
      if (route.request().postDataJSON().kind !== "search")
        return route.continue();
      await route.fulfill({
        json: {
          folder: null,
          previous: null,
          next: null,
          nextCursor: null,
          results: Array.from({ length: 20 }, (_, index) => ({
            id:
              index === 19
                ? two
                : `00000000-0000-4000-a000-${String(index + 100).padStart(12, "0")}`,
            title:
              index === 19
                ? "Another shared note"
                : `Reading note ${index + 1}`,
            updatedAt: "2026-10-21T12:00:00.000Z",
            notebookName: "Reading list",
          })),
        },
      });
    });
    await field.fill("note");
    await expect(dialog.getByRole("option")).toHaveCount(20);
    for (let index = 1; index < 20; index++) await field.press("ArrowDown");
    await expect(result).toHaveAttribute("aria-selected", "true");
    await expect(result).toBeInViewport({ ratio: 1 });
    await expect(field).toBeFocused();
    await page.screenshot({
      path: info.outputPath("reader-active-result-phone.png"),
    });
    await result.tap();
    await expect(page.locator("article h1")).toHaveText("Another shared note");
  } finally {
    await context.close();
  }
});

test("slow navigation keeps the shell stable and an obsolete response cannot replace the selection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${root}/notes/${one}`);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/read", async (route) => {
    if (route.request().postDataJSON().id === two) await gate;
    await route.continue();
  });
  const before = await page.locator(".shared-navigation").boundingBox();
  try {
    await page.locator(".shared-next-note").dispatchEvent("click");
    await expect(page.locator(".shared-skeleton")).toBeVisible();
    if (process.env.CAPTURE_READER)
      await page.screenshot({
        path: "../../documentation/design/screenshots/shared-readers/navigation-loading-1440.png",
      });
    const during = await page.locator(".shared-navigation").boundingBox();
    expect(Math.abs(during!.x - before!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(during!.y - before!.y)).toBeLessThanOrEqual(1);
    await page.locator(".shared-root").dispatchEvent("click");
    await expect(page.locator("article h1")).toHaveText("Ideas for autumn");
  } finally {
    release();
  }
  await expect(page.locator("article h1")).toHaveText("Ideas for autumn");
});

test("missing section keeps the note readable and arrow shortcuts respect text fields", async ({
  page,
}) => {
  await page.goto(`${root}/notes/${one}#section-renamed`);
  await expect(
    page.getByText("Section not found", { exact: false }),
  ).toBeVisible();
  await expect(page.locator(".memory-markdown")).toBeVisible();
  await page.keyboard.press("Control+Alt+o");
  await page.keyboard.press("ArrowRight");
  await expect(page).toHaveURL(new RegExp(`/notes/${one}#section-renamed$`));
  await page.locator("article h1").focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("article h1")).toHaveText("Another shared note");
});

test("a revoked candidate cannot paint after hover", async ({
  page,
  request,
}) => {
  // Own token avoids racing the other shared-reader cases.
  const share = `gsh_${"D".repeat(43)}`;
  try {
    await page.goto(`/s/${share}/notes/${one}`);
    const warmed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/read") && response.status() === 200,
    );
    await page.locator(".shared-next-note").hover();
    await warmed;
    await request.post(`${fixture}/_fixture/${share}`, {
      data: { revoked: true },
    });
    await page.locator(".shared-next-note").click();
    await expect(
      page.getByRole("heading", { name: "This link is unavailable" }),
    ).toBeVisible();
    await expect(page.getByText("One more useful thought.")).toHaveCount(0);
  } finally {
    await request.post(`${fixture}/_fixture/${share}`, { data: {} });
  }
});

test("sidebar paging keeps the article and retained pages through a sibling switch", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${root}/notes/${one}`);
  const nav = page.getByRole("navigation", { name: "Notebook contents" });
  await nav.getByRole("link", { name: "More notes" }).click();
  await expect(page.locator("article h1")).toHaveText("A shared idea");
  await expect(
    nav.getByRole("link", { name: "Another shared note", exact: true }),
  ).toBeVisible();
  await nav
    .getByRole("link", { name: "Another shared note", exact: true })
    .click();
  await expect(page.locator("article h1")).toHaveText("Another shared note");
  await expect(
    nav.getByRole("link", { name: "Another shared note", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    nav.getByRole("link", { name: "A shared idea", exact: true }),
  ).toBeVisible();
});

for (const width of [1440, 390])
  test(`blocked section copying focuses and selects the manual link at ${width}px`, async ({
    page,
  }) => {
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: () => Promise.reject(new Error("blocked")) },
        configurable: true,
      }),
    );
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${root}/notes/${one}`);
    await page
      .locator(width === 1440 ? ".shared-outline" : ".memory-markdown")
      .getByRole("button", { name: "Copy link to Decisions", exact: true })
      .click();
    const field = page.getByRole("textbox", {
      name: "Section link",
      exact: true,
    });
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(
      new RegExp(`/notes/${one}#section-decisions$`),
    );
    expect(
      await field.evaluate(
        (element: HTMLInputElement) =>
          element.selectionEnd! - element.selectionStart!,
      ),
    ).toBe((await field.inputValue()).length);
  });
