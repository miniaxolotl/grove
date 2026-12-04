import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test, expect } from "@playwright/test";

// Exercise PostHog's installed sanitizer, not a separately installed test copy.
const require = createRequire(import.meta.url);
const posthogRequire = createRequire(require.resolve("posthog-js"));
const sanitizer = join(
  dirname(posthogRequire.resolve("dompurify")),
  "purify.js",
);

test("installed PostHog sanitizer does not reconstruct template expressions after reparsing", async ({
  page,
}) => {
  await page.route("**/*", (route) => route.abort());
  await page.addScriptTag({ path: sanitizer });
  const result = await page.evaluate(() => {
    const purifier = (
      window as unknown as {
        DOMPurify: {
          sanitize(
            input: string,
            options?: { SAFE_FOR_TEMPLATES: boolean },
          ): string;
        };
      }
    ).DOMPurify;
    const reparsed = [
      "<form><div>{</form><form>{7*7}</form>}",
      "<b><i>}<x></x>}{</i>{7*7}</b>}",
      "<p>{{7*7}}</p>",
    ].flatMap((input) => {
      const host = document.createElement("div");
      host.innerHTML = purifier.sanitize(input, { SAFE_FOR_TEMPLATES: true });
      // Template engines compile individual text nodes. Do not concatenate
      // text separated by real elements and mistake that for a live expression.
      const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
      const texts: string[] = [];
      while (walker.nextNode())
        texts.push(walker.currentNode.textContent ?? "");
      return texts;
    });
    return {
      reparsed,
      ordinary: purifier.sanitize(
        "<p>Hello <strong>Grove</strong><script>synthetic()</script></p>",
      ),
    };
  });
  for (const text of result.reparsed) expect(text).not.toMatch(/{{|}}/);
  expect(result.ordinary).toBe("<p>Hello <strong>Grove</strong></p>");
});
