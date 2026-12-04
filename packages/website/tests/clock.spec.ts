import { expect, test } from "@playwright/test";
import { setTimeout } from "node:timers/promises";
import { pauseClock } from "./fixtures/clock";

for (const delay of [0, 50]) {
  test(`paused test clocks tolerate ${delay}ms browser delivery without advancing autosave`, async ({
    page,
  }) => {
    // Delay the actual browser command after the host has sampled its target.
    // With install-then-pause, the running browser can pass that target in transit.
    const clock = new Proxy(page.clock, {
      get(target, key) {
        if (key === "pauseAt")
          return async (time: Date) => {
            await setTimeout(delay);
            await page.evaluate(() => Date.now());
            return target.pauseAt(time);
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await pauseClock({ clock });
    await page.evaluate(() => {
      document.body.textContent = "dirty";
      window.setTimeout(() => (document.body.textContent = "saved"), 450);
    });
    const now = await page.evaluate(() => Date.now());
    await setTimeout(50);
    expect(await page.evaluate(() => Date.now())).toBe(now);
    await page.clock.runFor(449);
    await expect(page.locator("body")).toHaveText("dirty");
    await page.clock.runFor(1);
    await expect(page.locator("body")).toHaveText("saved");
    await page.clock.resume();
    await expect
      .poll(() => page.evaluate(() => Date.now()))
      .toBeGreaterThan(now + 450);
  });
}
