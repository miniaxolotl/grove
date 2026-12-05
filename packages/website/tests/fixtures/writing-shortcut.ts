import type { Page } from "@playwright/test";

/** CodeMirror resolves Mod from the browser platform, not the test runner OS. */
export async function writingHistoryKey(page: Page, redo = false) {
  const modifier = await page.evaluate(() =>
    /Mac|iPhone|iPad/.test(navigator.platform + navigator.userAgent)
      ? "Meta"
      : "Control",
  );
  return `${modifier}+${redo ? "Shift+" : ""}z`;
}
