import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { fixture } from "./fixtures/workspace-fixture";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
const id = "00000000-0000-4000-a000-000000000101";
const file = {
  id,
  source: "chat",
  kind: "document",
  filename: "Reference.txt",
  bytes: 100,
  status: "ready",
  state: "retained",
  createdAt: "2026-10-25T12:00:00Z",
  expiresAt: null,
  locationCount: 1,
};
const storage = {
  budgetBytes: 100,
  byteLimit: 1073741824,
  attempts: 1,
  attemptLimit: 1000,
  stagingBytes: 0,
  stagingLimit: 78643200,
  visibleBytes: 100,
  fileCount: 1,
};
const locations = {
  items: [
    {
      key: `chat:${id}`,
      title: "Reference conversation",
      memoryId: null,
      projectId: null,
      projectName: null,
      conversationId: id,
      batchId: null,
      archived: false,
      historical: false,
      downloadPath: null,
    },
  ],
  nextCursor: null,
};

test("an initial file-list failure does not describe the storage summary as stale", async ({
  page,
}) => {
  await fixture(page);
  await page.route("**/api/grove/admin", (route) =>
    route.fulfill({ json: { success: true, data: { role: "member" } } }),
  );
  await page.route("**/api/grove/files/storage", (route) =>
    route.fulfill({ json: { success: true, data: storage } }),
  );
  await page.route("**/api/grove/files/search", (route) =>
    route.fulfill({
      status: 503,
      json: { success: false, error: { code: "unavailable" } },
    }),
  );
  await page.goto(`${base}/app/settings/files`);
  await expect(
    page.getByText("Files are currently unavailable.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".files-refresh-status")).toBeEmpty();
});

for (const width of [320, 390, 768, 1440]) {
  test(`location refresh keeps its links and retry target stationary at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    await page.route("**/api/grove/admin", (route) =>
      route.fulfill({ json: { success: true, data: { role: "member" } } }),
    );
    for (const [part, data] of Object.entries({
      storage,
      search: { items: [file], nextCursor: null },
    }))
      await page.route(`**/api/grove/files/${part}`, (route) =>
        route.fulfill({ json: { success: true, data } }),
      );
    let fail = false;
    let hold = false;
    let calls = 0;
    let release = () => {};
    await page.route("**/api/grove/files/locations", async (route) => {
      calls++;
      if (hold)
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      await route.fulfill(
        fail
          ? {
              status: 503,
              json: {
                success: false,
                error: {
                  code: "unavailable",
                  message: "Locations are unavailable",
                },
              },
            }
          : { json: { success: true, data: locations } },
      );
    });
    await page.goto(`${base}/app/settings/files`);
    await page.getByText("Reference.txt", { exact: true }).click();
    const link = page.getByRole("link", {
      name: "Reference conversation",
      exact: true,
    });
    await expect(link).toBeVisible();
    const before = await link.boundingBox();
    fail = true;
    await page
      .getByRole("button", { name: "Refresh files", exact: true })
      .click();
    const retry = page.getByRole("button", {
      name: "Refresh locations for Reference.txt",
    });
    await expect(page.locator(".file-locations-feedback")).toContainText(
      "Refresh failed.",
    );
    await expect(retry).toBeVisible();
    expect((await link.boundingBox())!.y).toBe(before!.y);
    await page.screenshot({
      path: info.outputPath(`locations-failed-${width}.png`),
    });
    const retryBefore = await retry.boundingBox();
    const callsBefore = calls;
    hold = true;
    fail = false;
    await retry.focus();
    await retry.press("Enter");
    await expect.poll(() => calls).toBe(callsBefore + 1);
    await expect(retry).toBeDisabled();
    await expect(page.locator(".file-locations-feedback")).toContainText(
      "Refreshing locations…",
    );
    await page.screenshot({
      path: info.outputPath(`locations-pending-${width}.png`),
    });
    await retry.press("Enter");
    await retry.press("Space");
    expect(calls).toBe(callsBefore + 1);
    // The global action must reuse, not cancel/restart, the pending location read.
    await page
      .getByRole("button", { name: "Refresh files", exact: true })
      .click();
    await expect(page.locator(".files-refresh-status")).toHaveText("");
    expect(calls).toBe(callsBefore + 1);
    await retry.focus();
    release();
    await expect(retry).toBeEnabled();
    await expect(retry).toBeFocused();
    expect(await retry.boundingBox()).toEqual(retryBefore);
    expect((await link.boundingBox())!.y).toBe(before!.y);
    await page.context().setOffline(true);
    await retry.press("Enter");
    await expect(page.locator(".file-locations-feedback")).toContainText(
      "Waiting for a connection…",
    );
    await expect(retry).toBeDisabled();
    await retry.press("Space");
    expect(calls).toBe(callsBefore + 1);
    hold = false;
    await page.context().setOffline(false);
    await expect(retry).toBeEnabled();
    await expect(retry).toBeFocused();
    expect((await link.boundingBox())!.y).toBe(before!.y);
    await page.screenshot({ path: info.outputPath(`locations-${width}.png`) });
  });

  test(`Files refresh preserves layout, drafts and focus through pending, failure and reconnect at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 900 });
    await fixture(page);
    await page.route("**/api/grove/admin", (route) =>
      route.fulfill({ json: { success: true, data: { role: "member" } } }),
    );
    let fail = false;
    let hold = false;
    const calls = { search: 0, storage: 0 };
    const releases: (() => void)[] = [];
    for (const [part, data] of Object.entries({
      storage,
      search: { items: [file], nextCursor: null },
    })) {
      await page.route(`**/api/grove/files/${part}`, async (route) => {
        calls[part as keyof typeof calls]++;
        if (hold)
          await new Promise<void>((resolve) => {
            releases.push(resolve);
          });
        await route.fulfill(
          fail
            ? {
                status: 503,
                json: {
                  success: false,
                  error: {
                    code: "unavailable",
                    message: "Files are unavailable",
                  },
                },
              }
            : { json: { success: true, data } },
        );
      });
    }
    await page.goto(`${base}/app/settings/files`);
    const row = page.locator(".file-row").first();
    await expect(row).toBeVisible();
    const search = page.getByRole("searchbox", {
      name: "Search files",
      exact: true,
    });
    await search.fill("Unsubmitted search");
    const refresh = page.getByRole("button", {
      name: "Refresh files",
      exact: true,
    });
    await refresh.focus();
    const rowNode = await row.elementHandle();
    const rowBefore = await row.boundingBox();
    const headingBefore = await page.locator(".files-heading h2").boundingBox();
    const refreshBefore = await refresh.boundingBox();
    const callsBefore = { ...calls };
    hold = true;
    fail = true;
    await refresh.press("Enter");
    await expect(refresh).toBeDisabled();
    await expect(page.locator(".files-refresh-status")).toHaveText(
      "Refreshing files…",
    );
    await refresh.press("Enter");
    await refresh.press("Space");
    await expect
      .poll(() => calls)
      .toEqual({
        search: callsBefore.search + 1,
        storage: callsBefore.storage + 1,
      });
    expect(await row.boundingBox()).toEqual(rowBefore);
    hold = false;
    releases.forEach((resolve) => resolve());
    await expect(page.locator(".files-refresh-status")).toHaveText(
      "Couldn’t refresh. Showing the last loaded data.",
    );
    await expect(refresh).toBeEnabled();
    await expect(refresh).toBeFocused();
    expect(await row.boundingBox()).toEqual(rowBefore);
    expect(await refresh.boundingBox()).toEqual(refreshBefore);
    expect(await page.locator(".files-heading h2").boundingBox()).toEqual(
      headingBefore,
    );
    await expect(search).toHaveValue("Unsubmitted search");
    await page.screenshot({ path: info.outputPath(`failed-${width}.png`) });
    fail = false;
    await page.context().setOffline(true);
    await refresh.press("Enter");
    await expect(page.locator(".files-refresh-status")).toHaveText(
      "Waiting for a connection…",
    );
    await expect(refresh).toBeDisabled();
    await refresh.press("Space");
    expect(await row.boundingBox()).toEqual(rowBefore);
    await page.context().setOffline(false);
    await expect(page.locator(".files-refresh-status")).toHaveText("");
    await expect(refresh).toBeEnabled();
    await expect(refresh).toBeFocused();
    await expect(search).toHaveValue("Unsubmitted search");
    expect(await row.evaluate((node, old) => node === old, rowNode)).toBe(true);
    expect(await row.boundingBox()).toEqual(rowBefore);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
    expect(
      (await new AxeBuilder({ page }).include(".files-panel").analyze())
        .violations,
    ).toEqual([]);
  });
}
