import type { Page } from "@playwright/test";

/** Freeze timers before editing so autosave cannot win a keyboard/refresh race. */
export async function pauseClock(page: Pick<Page, "clock">) {
  // pauseAt installs the clock itself. A separate install starts it running,
  // so the browser can pass a host-sampled pause target before it is delivered.
  await page.clock.pauseAt(new Date());
}
