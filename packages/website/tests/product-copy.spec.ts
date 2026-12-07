import { test, expect } from "@playwright/test";
import { fixture, note } from "./fixtures/workspace-fixture";
import { chooseOption } from "./fixtures/select";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;

for (const width of [1440, 320]) {
  test(`topic filters describe filtering and name the selected value at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const state = await fixture(page);
    const topic = "révision & winter garden observations";
    const original = structuredClone([...state.records.values()]);
    await page.goto(`${base}/app`);
    await expect(page.locator(".memory-open")).toHaveCount(2);
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    const panel = page.getByRole("dialog", { name: "Filter notes" });
    for (const name of [
      "Sort by",
      "Notebook",
      "Note type",
      "Keep for",
      "Source",
      "Last updated",
    ]) {
      await expect(
        panel.getByRole("combobox", { name, exact: true }),
      ).toBeVisible();
    }
    const suggestions = panel
      .locator("summary")
      .filter({ hasText: "Suggested tags" });
    await suggestions.click();
    await panel
      .getByRole("button", { name: "Filter by tag: testing", exact: true })
      .press("Enter");
    await expect(suggestions).toBeFocused();
    await expect(
      panel.getByRole("button", { name: "Clear tag filter: testing" }),
    ).toBeVisible();
    await suggestions.press("Enter");
    await expect(
      panel.getByRole("button", { name: "Filter by tag: frontend" }),
    ).toBeVisible();
    await panel.getByLabel("Topic tag").fill(topic);
    await panel.getByLabel("Topic tag").press("Enter");
    await expect
      .poll(
        () =>
          state.calls.filter((call) => call.path === "/memories/search").at(-1)
            ?.body,
      )
      .toMatchObject({ tag: topic });
    const chip = panel.getByRole("button", {
      name: `Clear tag filter: ${topic}`,
      exact: true,
    });
    await expect(chip).toHaveText(topic);
    await page.screenshot({
      path: info.outputPath(`topic-filter-${width}.png`),
    });
    await chip.press("Enter");
    await expect(
      panel.getByRole("button", { name: "Done", exact: true }),
    ).toBeFocused();
    await expect(chip).toHaveCount(0);
    expect([...state.records.values()]).toEqual(original);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("a short viewport keeps the focused topic field clear of the filter footer", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 568, height: 240 });
  await fixture(page);
  await page.goto(`${base}/app`);
  const trigger = page.getByRole("button", { name: "Filters", exact: true });
  await trigger.click();
  const panel = page.getByRole("dialog", { name: "Filter notes" });
  const topic = panel.getByLabel("Topic tag");
  await topic.focus();
  await expect
    .poll(() =>
      topic.evaluate((input) => {
        const rect = input.getBoundingClientRect();
        return (
          document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          ) === input
        );
      }),
    )
    .toBe(true);
  await topic.fill("spring");
  await page.screenshot({ path: info.outputPath("filters-short.png") });
  await panel.getByRole("button", { name: "Done" }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(
    panel.getByRole("button", { name: "Clear tag filter: spring" }),
  ).toBeVisible();
});

test("source filtering describes origin and web edits keep imported and agent origins", async ({
  page,
}) => {
  const state = await fixture(page);
  const origins = ["website", "import", "opencode"] as const;
  state.records.clear();
  for (const [index, agent] of origins.entries()) {
    const id = `00000000-0000-4000-a000-00000000003${index}`;
    state.records.set(id, {
      ...structuredClone(note),
      id,
      content: `# ${agent} origin\n\nOriginal text.`,
      source: { ...note.source, agent },
    });
    await page.goto(`${base}/app/memories/${id}?mode=edit`);
    const editor = page.getByRole("textbox", {
      name: "What should stay with you?",
    });
    await expect(editor).toBeEditable();
    await editor.fill(`# ${agent} origin\n\nEdited on the web.`);
    await editor.press("Control+s");
    await expect
      .poll(() => state.records.get(id)?.version)
      .toBe(note.version + 1);
    expect(state.records.get(id)?.source.agent).toBe(agent);
  }
  await page.goto(`${base}/app`);
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Filter notes" });
  const source = panel.getByRole("combobox", { name: "Source", exact: true });
  await source.click();
  await expect(
    page.getByRole("option", { name: "Grove web app", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await chooseOption(source, "website");
  await expect(
    panel.getByRole("button", {
      name: "Clear source filter: Grove web app",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".memory-row")).toHaveCount(1);
  await expect(page.locator(".memory-row")).toContainText("website origin");
  await expect
    .poll(
      () =>
        state.calls.filter((call) => call.path === "/memories/search").at(-1)
          ?.body,
    )
    .toMatchObject({ sourceAgent: "website" });
});

for (const name of ["NotAllowedError", "NotFoundError", "UnknownError"]) {
  test(`recording explains ${name} safely and keeps the note editable`, async ({
    page,
  }) => {
    await fixture(page);
    await page.addInitScript((name) => {
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: {
          getUserMedia: async () => {
            throw new DOMException("PRIVATE_MICROPHONE_CANARY", name);
          },
        },
      });
    }, name);
    await page.goto(`${base}/app/memories/${note.id}?mode=edit`);
    const editor = page.getByRole("textbox", {
      name: "What should stay with you?",
    });
    await expect(editor).toBeVisible();
    const before = await editor.textContent();
    await page.getByRole("button", { name: "Add media", exact: true }).click();
    await page
      .getByRole("button", { name: "Record audio", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("PCM WAV");
    await expect(page.getByText("PRIVATE_MICROPHONE_CANARY")).toHaveCount(0);
    await expect(editor).toHaveText(before!);
    await expect(editor).toBeEditable();
  });
}
