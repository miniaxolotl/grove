/* global URL, chrome, document, innerWidth, getComputedStyle, Event, navigator */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import process from "node:process";
const require = createRequire(
  new URL("../packages/website/package.json", import.meta.url),
);
const { chromium, expect } = require("@playwright/test");
const { default: AxeBuilder } = require("@axe-core/playwright");

async function writingUiFixture(
  run,
  {
    partial = false,
    deletion = false,
    ai = false,
    uncertain = false,
    wrappedStyles = false,
  } = {},
) {
  const { build } = await import("esbuild");
  const result = await build({
    stdin: {
      contents: `
        import { WritingController } from "./packages/browser-extension/src/writing/controller.ts";
        import { writingSettingsSchema } from "./packages/browser-extension/src/writing/core.ts";
        import { writingPolicy, writingTools } from "./lib/shared/src/writing-assistance.ts";
        import { GroveError } from "./lib/shared/src/contracts.ts";
        if (${wrappedStyles}) Object.defineProperty(ShadowRoot.prototype, "adoptedStyleSheets", {
          configurable:true, get(){return []}, set(){throw new Error("Accessing from Xray wrapper is not supported.")}
        });
        let editor = document.querySelector("textarea");
        if (${partial}) {
          const rich = document.createElement("div");
          rich.contentEditable = "true";
          rich.setAttribute("aria-label","Message");
          rich.style.cssText = editor.style.cssText + ";overflow:auto";
          rich.textContent = editor.value + " word".repeat(1400);
          editor.replaceWith(rich);
          editor = rich;
        }
        const issues = [
          {id:"typo",rule:"spelling",message:"spelling",original:"sentnce",from:10,to:17,replacements:${deletion ? '[""]' : '["sentence","sentences"]'}},
          {id:"article",rule:"articles",message:"articles",original:"a",from:29,to:30,replacements:["an"]}
        ];
        globalThis.writingUi = {enhanced:0, requests:[], reads:0, consented:false, settings:writingSettingsSchema.parse({automatic:false,aiRewrites:${ai}})};
        globalThis.writingUi.renameRewrite = () => { writingTools.find(tool=>tool.id==="rewrite").label="Reword selection"; };
        const availability = () => ({available:true, authorized:true, consented:globalThis.writingUi.consented, policy:writingPolicy+":aaaaaaaaaaaaaaaa",provider:"Synthetic AI provider. Selection and nearby text are sent."});
        const workFor = (input) => ({
          id:input.id,tool:input.tool,status:"completed",expiresAt:new Date(Date.now()+60000).toISOString(),
          result:{original:input.sentence,tool:input.tool,language:"en",alternatives:["This sentence is clearer.","Here is another sentence.","<script>literal</script>"]}
        });
        globalThis.writingUi.controller = new WritingController(editor, {
          settings:()=>globalThis.writingUi.settings,
          check:async()=>({language:"en",issues,checkedTo:37,complete:true}),
          enhanced:async()=>{globalThis.writingUi.enhanced++;return {issues:[],notice:""};},
          addWord:async()=>{}, status:()=>{}, indicator:true,
          ...(${ai} ? {tools:{
            availability,
            consent:async()=>{globalThis.writingUi.consented=true;return availability();},
            request:async(input)=>{
              globalThis.writingUi.requests.push(input);
              if (globalThis.writingUi.failure === "limit") throw new GroveError("usage_limit","PRIVATE_DIAGNOSTIC",429,{resource:"writing",resetAt:"2026-12-09T12:30:00Z"});
              if (globalThis.writingUi.failure === "unknown") throw new Error("PRIVATE_DIAGNOSTIC");
              return ${uncertain} ? {...workFor(input),status:"uncertain",result:null} : workFor(input);
            },
            get:async()=>{globalThis.writingUi.reads++;return workFor(globalThis.writingUi.requests.at(-1));},cancel:async()=>{}
          }} : {})
        });
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
    format: "iife",
    platform: "browser",
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      permissions: ["clipboard-read", "clipboard-write"],
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://writing-ui.test/", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<label>Message<textarea rows="6" style="display:block;width:500px;height:180px;margin:60px">This is a sentnce. This is an a apple.</textarea></label>',
      }),
    );
    await page.goto("https://writing-ui.test/");
    await page.addScriptTag({ content: result.outputFiles[0].text });
    assert.deepEqual(errors, []);
    await run(page);
  } finally {
    await browser.close();
  }
}

test("opening writing review is local-only while explicit checking can use enhanced consent", async () => {
  await writingUiFixture(async (page) => {
    await page.evaluate(() => globalThis.writingUi.controller.reviewOpen());
    const card = page.getByRole("dialog", { name: "Writing suggestions" });
    await expect(card.locator(".issue-label")).toHaveCount(2);
    assert.equal(
      await page.evaluate(() => globalThis.writingUi.enhanced),
      0,
      "opening an unchecked editor must not enter the manual enhanced path",
    );
    const toggle = card.getByRole("switch", { name: "Checking in this field" });
    await toggle.uncheck();
    await toggle.check();
    await expect(card.locator(".issue-label")).toHaveCount(2);
    assert.equal(
      await page.evaluate(() => globalThis.writingUi.enhanced),
      0,
      "resuming a field does not authorize a manual paragraph upload",
    );
    await card
      .getByRole("button", { name: "Check writing", exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => globalThis.writingUi.enhanced))
      .toBe(1);
  });
});

test("double-clicking a marked word opens its correction without swallowing the next caret placement", async () => {
  await writingUiFixture(async (page) => {
    await page.evaluate(() => globalThis.writingUi.controller.reviewOpen());
    const card = page.getByRole("dialog", { name: "Writing suggestions" });
    await expect(card.locator(".issue-label")).toHaveCount(2);
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    const marker = page.locator('mark[data-issue="typo"]');
    const box = await marker.boundingBox();
    assert.ok(box);
    const y = box.y + box.height / 2;
    await page.mouse.dblclick(box.x + box.width / 2, y);
    await expect(card.locator(".replacement").first()).toHaveText("sentence");
    await page.mouse.click(box.x + box.width + 1, y);
    await expect(card).toBeHidden();
    await page.keyboard.type("!");
    await expect(page.locator("textarea")).toHaveValue(
      "This is a sentnce!. This is an a apple.",
    );
    assert.equal(await page.evaluate(() => globalThis.writingUi.enhanced), 0);
  });
});

test("writing popup styles survive content-script wrappers without constructed sheet adoption", async () => {
  await writingUiFixture(
    async (page) => {
      await page.locator("textarea").focus();
      await page.evaluate(() => globalThis.writingUi.controller.reviewOpen());
      const card = page.getByRole("dialog", { name: "Writing suggestions" });
      await expect(card).toBeVisible();
      await expect(card).toHaveCSS("position", "fixed");
      await card.locator(".issue-label").first().click();
      await expect(card.locator(".replacement").first()).toHaveText("sentence");
      await card
        .getByRole("button", { name: "Close writing suggestions" })
        .click();
      await page
        .locator("textarea")
        .evaluate((element) => element.setSelectionRange(0, 18));
      await page.getByRole("button", { name: "Use AI", exact: true }).click();
      await expect(
        page.getByRole("dialog", { name: "AI writing tools" }),
      ).toHaveCSS("position", "fixed");
    },
    { ai: true, wrappedStyles: true },
  );
});

test("writing detail preserves its category filter when returning to all issues", async () => {
  await writingUiFixture(async (page) => {
    await page.evaluate(() => globalThis.writingUi.controller.reviewOpen());
    const card = page.getByRole("dialog", { name: "Writing suggestions" });
    await expect(card.locator(".issue-label")).toHaveCount(2);
    await card.getByRole("button", { name: "Spelling 1", exact: true }).click();
    await card.locator(".issue-label").click();
    await card.getByRole("button", { name: "All issues", exact: true }).click();
    await expect(
      card.getByRole("button", { name: "Spelling 1", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(card.locator(".issue-label:visible")).toHaveCount(1);
    await card.getByRole("button", { name: "Grammar 1", exact: true }).click();
    await page.evaluate(() => {
      const controller = globalThis.writingUi.controller;
      controller.reviewOpen(
        controller.state().issues.find((issue) => issue.rule === "spelling"),
      );
    });
    await card.getByRole("button", { name: "All issues", exact: true }).click();
    await expect(
      card.getByRole("button", { name: "Grammar 1", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      card.locator('.issue-label[data-category="grammar"]'),
    ).toBeFocused();
    await card.getByRole("button", { name: "Spelling 1", exact: true }).click();
    await card.locator(".issue-label").click();
    const ignore = card.getByRole("button", {
      name: "Ignore “sentnce”",
      exact: true,
    });
    await ignore.evaluate((button) => {
      button.textContent = "Keep this wording";
    });
    await ignore.click();
    await expect(
      card.getByRole("button", { name: "Spelling 0", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(card).toContainText("No spelling issues.");
    await expect(
      card.getByRole("button", { name: "Check writing", exact: true }),
    ).toBeFocused();
    await expect(page.locator("textarea")).toHaveValue(
      "This is a sentnce. This is an a apple.",
    );
  });
});

test("partial rich-text corrections offer copying without editing or hiding the issue", async () => {
  await writingUiFixture(
    async (page) => {
      await page.evaluate(() => globalThis.writingUi.controller.reviewOpen());
      const card = page.getByRole("dialog", { name: "Writing suggestions" });
      await card.locator('.issue-label[data-original="sentnce"]').click();
      const before = await page
        .locator('[contenteditable="true"]')
        .textContent();
      await card
        .getByRole("button", {
          name: "Copy correction “sentence” for “sentnce”",
          exact: true,
        })
        .click();
      await expect(card).toContainText("Correction copied.");
      assert.equal(
        await page.evaluate(() => navigator.clipboard.readText()),
        "sentence",
      );
      assert.equal(
        await page.locator('[contenteditable="true"]').textContent(),
        before,
      );
      await expect(
        card.locator(".issue-row:visible .issue-original"),
      ).toHaveText("sentnce");
    },
    { partial: true },
  );
});

test("copy-only deletion explains manual removal and never offers an empty clipboard fix", async () => {
  await writingUiFixture(
    async (page) => {
      await page.evaluate(() => globalThis.writingUi.controller.reviewOpen());
      const card = page.getByRole("dialog", { name: "Writing suggestions" });
      await card.locator('.issue-label[data-original="sentnce"]').click();
      await expect(card.locator(".manual-correction")).toContainText(
        "Remove “sentnce” in the text.",
      );
      await expect(card.locator(".replacement")).toHaveCount(0);
      await expect(
        card.getByRole("button", { name: "Ignore “sentnce”", exact: true }),
      ).toBeFocused();
    },
    { partial: true, deletion: true },
  );
});

test("rewrite results close when internal editor scrolling hides their source", async () => {
  await writingUiFixture(
    async (page) => {
      const field = page.locator("textarea");
      await field.fill(
        "This is a sentnce.\n" + "Another paragraph.\n".repeat(40),
      );
      await field.evaluate((element) => {
        element.focus();
        element.setSelectionRange(0, 18);
        element.scrollTop = 0;
      });
      await page.getByRole("button", { name: "Use AI", exact: true }).click();
      await page
        .getByRole("menuitem", { name: "Rewrite", exact: true })
        .click();
      const card = page.getByRole("dialog", { name: "AI writing tools" });
      await card.getByRole("button", { name: "Generate alternatives" }).click();
      await expect(card.locator(".alternative-text")).toHaveCount(3);
      const before = await field.inputValue();
      await field.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
        element.dispatchEvent(new Event("scroll"));
      });
      await expect(card).toBeHidden();
      await expect(field).toHaveValue(before);
      assert.equal(
        await page.evaluate(() => globalThis.writingUi.requests.length),
        1,
      );
    },
    { ai: true },
  );
});

for (const hiddenFor of [5_000, 61_000]) {
  test(`returning after ${hiddenFor}ms hidden keeps rewrite expiry without requesting new work`, async () => {
    await writingUiFixture(
      async (page) => {
        await page.clock.install();
        await page.locator("textarea").evaluate((element) => {
          element.focus();
          element.setSelectionRange(0, 18);
        });
        await page.getByRole("button", { name: "Use AI", exact: true }).click();
        await page
          .getByRole("menuitem", { name: "Rewrite", exact: true })
          .click();
        const card = page.getByRole("dialog", { name: "AI writing tools" });
        await card
          .getByRole("button", { name: "Generate alternatives" })
          .click();
        await expect(card.locator(".alternative-text")).toHaveCount(3);
        await page.evaluate(() => {
          Object.defineProperty(document, "hidden", {
            configurable: true,
            value: true,
          });
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await page.clock.fastForward(hiddenFor);
        await page.evaluate(() => {
          Object.defineProperty(document, "hidden", {
            configurable: true,
            value: false,
          });
          document.dispatchEvent(new Event("visibilitychange"));
        });
        if (hiddenFor < 60_000) {
          await expect(card.locator(".alternative-text")).toHaveCount(3);
          await page.clock.fastForward(61_000 - hiddenFor);
        }
        await expect(card.locator(".alternative-text")).toHaveCount(0);
        await expect(card.getByRole("status")).toContainText("expired");
        assert.equal(
          await page.evaluate(() => globalThis.writingUi.requests.length),
          1,
        );
        assert.equal(await page.evaluate(() => globalThis.writingUi.reads), 0);
      },
      { ai: true },
    );
  });
}

test("rewrite review uses explicit consent and separate readable Replace and Copy actions", async () => {
  await writingUiFixture(
    async (page) => {
      const field = page.locator("textarea");
      await field.evaluate((element) => {
        element.focus();
        element.setSelectionRange(0, 18);
      });
      await page.getByRole("button", { name: "Use AI", exact: true }).click();
      assert.equal(
        await page.evaluate(() => globalThis.writingUi.requests.length),
        0,
      );
      await page
        .getByRole("menuitem", { name: "Rewrite", exact: true })
        .click();
      const card = page.getByRole("dialog", { name: "AI writing tools" });
      await expect(
        card.getByRole("button", { name: "Generate alternatives" }),
      ).toBeVisible();
      assert.equal(
        await page.evaluate(() => globalThis.writingUi.requests.length),
        0,
      );
      await card.getByRole("button", { name: "Generate alternatives" }).click();
      await expect(card.locator(".alternative-text")).toHaveCount(3);
      await expect(card.locator("script")).toHaveCount(0);
      await expect(card.locator(".alternative-text").last()).toHaveText(
        "<script>literal</script>",
      );
      const before = await field.inputValue();
      await card
        .getByRole("button", { name: "Copy alternative 1", exact: true })
        .first()
        .click();
      await expect(card.getByRole("status")).toHaveText("Copied");
      assert.equal(await field.inputValue(), before);
      await card.locator("summary").filter({ hasText: "Original" }).click();
      await card.press("Escape");
      await expect(card).toBeVisible();
      await expect(card.locator("details")).not.toHaveAttribute("open", "");
      await card
        .getByRole("button", {
          name: "Replace with This sentence is clearer.",
          exact: true,
        })
        .click();
      await expect(field).toHaveValue(
        "This sentence is clearer. This is an a apple.",
      );
      await field.press("Control+z");
      await expect(field).toHaveValue(before);
      assert.equal(
        await page.evaluate(() => globalThis.writingUi.requests.length),
        1,
      );
    },
    { ai: true },
  );
});

test("uncertain rewrite acceptance offers status reconciliation without another generation", async () => {
  await writingUiFixture(
    async (page) => {
      await page.locator("textarea").evaluate((element) => {
        element.focus();
        element.setSelectionRange(0, 18);
      });
      await page.getByRole("button", { name: "Use AI", exact: true }).click();
      await page
        .getByRole("menuitem", { name: "Rewrite", exact: true })
        .click();
      const card = page.getByRole("dialog", { name: "AI writing tools" });
      await card.getByRole("button", { name: "Generate alternatives" }).click();
      await expect(
        card.getByRole("button", { name: "Check status", exact: true }),
      ).toBeVisible();
      assert.equal(await page.evaluate(() => globalThis.writingUi.reads), 0);
      await card
        .getByRole("button", { name: "Check status", exact: true })
        .click();
      await expect(card.locator(".alternative-text")).toHaveCount(3);
      assert.equal(
        await page.evaluate(() => globalThis.writingUi.requests.length),
        1,
      );
      assert.equal(await page.evaluate(() => globalThis.writingUi.reads), 1);
    },
    { ai: true, uncertain: true },
  );
});

for (const failure of ["limit", "unknown"]) {
  test(`rewrite labels preserve tool identity and ${failure} errors stay useful and private`, async () => {
    await writingUiFixture(
      async (page) => {
        await page.evaluate((failure) => {
          globalThis.writingUi.renameRewrite();
          globalThis.writingUi.failure = failure;
          const field = document.querySelector("textarea");
          field.focus();
          field.setSelectionRange(0, 18);
        }, failure);
        await page.getByRole("button", { name: "Use AI", exact: true }).click();
        await page
          .getByRole("menuitem", { name: "Reword selection", exact: true })
          .click();
        const card = page.getByRole("dialog", { name: "AI writing tools" });
        await card
          .getByRole("button", { name: "Generate alternatives" })
          .click();
        await expect(card.locator(".status")).toContainText(
          failure === "limit"
            ? "Rewrite limit reached."
            : "Request not confirmed.",
        );
        await expect(card).not.toContainText("PRIVATE_DIAGNOSTIC");
        assert.equal(
          await page.evaluate(() => globalThis.writingUi.requests[0].tool),
          "rewrite",
        );
        assert.equal(
          await page.evaluate(() => globalThis.writingUi.requests.length),
          1,
        );
        await expect(
          card.getByRole("button", { name: "Check status", exact: true }),
        ).toHaveCount(failure === "unknown" ? 1 : 0);
        await expect(page.locator("textarea")).toHaveValue(
          "This is a sentnce. This is an a apple.",
        );
      },
      { ai: true },
    );
  });
}

test("installed margin writing keeps counts, pause, prose adapters and review scoped to the field", async () => {
  const directory = await mkdtemp(
    join(process.env.CI ? tmpdir() : "/tmp/opencode", "grove-margin-browser-"),
  );
  const extension = resolve("packages/browser-extension/dist/chrome");
  const context = await chromium.launchPersistentContext(directory, {
    channel: "chromium",
    headless: true,
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    ],
    viewport: { width: 900, height: 720 },
  });
  try {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const extensionId = new URL(worker.url()).host;
    await worker.evaluate(() => {
      globalThis.marginNetwork = 0;
      globalThis.fetch = async () => {
        globalThis.marginNetwork++;
        throw new Error("Local checks must not contact Grove");
      };
    });
    const page = await context.newPage();
    await page.route("https://margin-fixture.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html lang="en"><title>Writing review fixture</title><style>body{font:16px/1.5 system-ui;margin:32px;background:#fff;color:#212722}main{max-width:560px}label{display:block;margin-top:20px}textarea,input,[contenteditable]{box-sizing:border-box;font:16px/1.6 system-ui;border:1px solid #879289;border-radius:6px;padding:12px;width:100%}textarea{height:176px;resize:both}[contenteditable]{min-height:100px}button{font:inherit}</style><main><h1>Writing review</h1><label for="message">Message</label><textarea id="message" rows="6"></textarea><label for="subject">Subject</label><input id="subject" type="text"><label id="reply-label">Reply</label><div id="reply" aria-labelledby="reply-label" contenteditable="true"><p>This is a <b>sentnce</b>.</p><p>Keep <em>this formatting</em>.</p></div><label for="username">Username</label><input id="username" autocomplete="username"><label for="address">Shipping address</label><textarea id="address">PRIVATE_CANARY</textarea><div id="shadow"></div></main><script>globalThis.excludedReads=0;for(const id of ['username','address']){const e=document.getElementById(id);Object.defineProperty(e,'value',{get(){globalThis.excludedReads++;return 'PRIVATE_CANARY'},configurable:true})}const shadow=document.getElementById('shadow').attachShadow({mode:'open'});shadow.innerHTML='<label for="comment">Comment</label><textarea id="comment" rows="4" style="width:500px;height:100px;font:16px system-ui"></textarea>';</script></html>`,
      }),
    );
    await page.goto("https://margin-fixture.test/");
    const field = page.locator("#message");
    await field.fill("This is a sentnce. This is a apple.");
    const badge = page.locator(".badge");
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await expect(badge.locator(".badge-count")).toHaveText("2");
    await field.fill("This is a sentnce. This is a apple. This is a apple.");
    await expect(badge).toHaveAttribute("data-kind", "grammar");
    await expect(badge.locator(".badge-count")).toHaveText("3");
    await expect(badge).toHaveCSS("background-color", "rgb(248, 243, 237)");
    await expect(badge).toHaveCSS("color", "rgb(154, 77, 0)");
    await expect(badge.locator("svg")).toHaveAttribute("data-icon", "grammar");
    await field.fill("This is a sentnce. This is a sentnce. This is a apple.");
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await expect(badge.locator(".badge-count")).toHaveText("3");
    await expect(badge).toHaveCSS("background-color", "rgb(250, 240, 239)");
    await expect(badge).toHaveCSS("color", "rgb(180, 35, 24)");
    await expect(badge.locator("svg")).toHaveAttribute("data-icon", "spelling");
    await field.fill("This is a sentnce. This is a apple.");
    await expect(badge.locator(".badge-count")).toHaveText("2");
    await expect(badge).toHaveClass(/compact/);
    const before = await field.boundingBox();
    const bounds = await badge.boundingBox();
    assert.ok(
      bounds.x >= before.x &&
        bounds.x + bounds.width <= before.x + before.width,
      "indicator is at the right edge",
    );
    assert.ok(
      bounds.y >= before.y &&
        bounds.y + bounds.height <= before.y + before.height,
      "short text leaves an in-field bottom-right indicator",
    );
    await badge.click();
    const card = page.getByRole("dialog", { name: "Writing suggestions" });
    await expect(card).toBeVisible();
    await expect(card.locator(".issue-label").first()).toBeFocused();
    await card.getByRole("button", { name: "Grammar 1", exact: true }).click();
    await card.getByRole("button", { name: "All 2", exact: true }).click();
    assert.equal(
      await card.locator(".issue-label").first().getAttribute("data-original"),
      "sentnce",
      "returning from a category filter preserves source order",
    );
    assert.equal(
      await card
        .locator(".issue-row")
        .first()
        .evaluate(
          (element) => getComputedStyle(element).borderInlineStartWidth,
        ),
      "0px",
      "issue rows do not use decorative coloured left rails",
    );
    assert.equal(
      (await card.innerText()).includes("·"),
      false,
      "status uses plain language instead of dot-separated fragments",
    );
    assert.equal(
      await card.evaluate(
        (element) => element.getAnimations({ subtree: true }).length,
      ),
      0,
      "review has no decorative animation",
    );
    await expect(
      card.getByRole("switch", { name: "Checking in this field" }),
    ).toBeChecked();
    await card
      .locator(
        '.issue-label[data-original="sentnce"][data-category="spelling"]',
      )
      .click();
    await expect(card.locator(".review-title")).toHaveText("Spelling");
    await expect(card.locator(".review-filters")).toBeHidden();
    await expect(card.locator(".review-summary")).toBeHidden();
    await expect(card.locator(".issue-row:visible")).toHaveCount(1);
    await expect(card.locator("summary:visible")).toHaveText(["Options"]);
    await expect(
      card.getByText("Possible spelling mistake.", { exact: true }),
    ).toBeHidden();
    assert.ok(
      (await card.boundingBox()).height < 320,
      "one correction is a compact context menu, not the full review panel",
    );
    await card.getByRole("button", { name: "All issues", exact: true }).click();
    await expect(card.locator(".issue-row:visible")).toHaveCount(2);
    await expect(card.locator(".review-filters")).toBeVisible();
    await card.locator('.issue-label[data-original="sentnce"]').click();
    await card.locator("summary").filter({ hasText: "Options" }).click();
    await expect(
      card.getByRole("button", { name: "Add to dictionary", exact: true }),
    ).toBeVisible();
    await card.press("Escape");
    await expect(card).toBeVisible();
    await expect(card.locator(".issue-options")).not.toHaveAttribute(
      "open",
      "",
    );
    await card
      .getByRole("button", {
        name: "sentence — replace “sentnce”",
        exact: true,
      })
      .click();
    await expect(field).toHaveValue("This is a sentence. This is a apple.");
    await expect(badge.locator(".badge-count")).toHaveText("1");
    await field.press("Control+z");
    await expect(field).toHaveValue("This is a sentnce. This is a apple.");
    await expect(badge.locator(".badge-count")).toHaveText("2");
    assert.deepEqual(
      await field.boundingBox(),
      before,
      "checking/review/edit never resizes the host field",
    );
    await badge.click();
    await card
      .getByRole("switch", { name: "Checking in this field" })
      .uncheck();
    await expect(card).toContainText("Off here");
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    await expect(badge).toBeVisible();
    await expect(badge.locator(".badge-count")).toBeHidden();
    await expect(badge.locator("svg")).toHaveAttribute("data-icon", "paused");
    await expect(badge).toHaveCSS("background-color", "rgb(244, 245, 244)");
    await expect(badge).toHaveCSS("color", "rgb(105, 115, 105)");
    await field.fill("This is a sentnce.");
    await expect(badge).toHaveAttribute("data-kind", "neutral");
    await page.locator("#subject").fill("This is a sentnce.");
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    const subjectBounds = await page.locator("#subject").boundingBox();
    const subjectMark = await badge.boundingBox();
    assert.ok(
      subjectMark &&
        subjectMark.x >= subjectBounds.x &&
        subjectMark.x + subjectMark.width <=
          subjectBounds.x + subjectBounds.width &&
        subjectMark.y >= subjectBounds.y &&
        subjectMark.y + subjectMark.height <=
          subjectBounds.y + subjectBounds.height,
      "the input indicator is inside the field, not in an external gutter",
    );
    await page.locator("#subject").fill("sentnce ".repeat(80));
    await expect(badge).toHaveAttribute("aria-label", /issues?\./);
    await expect(badge).toBeHidden();
    await page.locator("#subject").press("Alt+Enter");
    await expect(card).toBeVisible();
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    await field.focus();
    await expect(badge).toHaveAttribute("aria-label", /Off here/);
    await field.press("Alt+Enter");
    await card.getByRole("switch", { name: "Checking in this field" }).check();
    await expect(card).toContainText("1 issue");
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    await field.fill("This is a sentence.");
    await expect(badge).toHaveAttribute("data-kind", "clean");
    await expect(badge.locator(".badge-count")).toHaveText("0");
    await expect(badge.locator(".badge-count")).toBeHidden();
    await expect(badge.locator("svg")).toHaveAttribute("data-icon", "clean");
    await expect(badge).toHaveCSS("background-color", "rgb(240, 244, 241)");
    await expect(badge).toHaveCSS("color", "rgb(36, 99, 59)");
    await field.fill("This is a sentence. ".repeat(400));
    await expect(badge).toHaveAttribute("aria-label", /Partly checked/);
    await expect(badge).toHaveAttribute("data-kind", "neutral");
    await expect(badge.locator("svg")).toBeHidden();
    await field.fill(
      "This is a sentnce. " + "This is a sentence. ".repeat(400),
    );
    await expect(badge).toHaveAttribute("aria-label", /1\+ issue/);
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await field.press("Alt+Enter");
    await card.locator('.issue-label[data-original="sentnce"]').click();
    await expect(card.locator(".review-summary")).toBeVisible();
    await expect(card.locator(".review-summary")).toContainText(
      "More text is unchecked.",
    );
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    for (const id of ["username", "address"]) {
      await page.locator(`#${id}`).focus();
      await expect(badge).toHaveCount(0);
    }
    assert.equal(await page.evaluate(() => globalThis.excludedReads), 0);
    const rich = page.locator("#reply");
    await rich.focus();
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await badge.click();
    await card
      .locator(
        '.issue-label[data-original="sentnce"][data-category="spelling"]',
      )
      .click();
    await card
      .getByRole("button", {
        name: "sentence — replace “sentnce”",
        exact: true,
      })
      .click();
    await expect(rich.locator("b")).toHaveText("sentence");
    await expect(rich.locator("em")).toHaveText("this formatting");
    await rich.press("Control+z");
    await expect(rich.locator("b")).toHaveText("sentnce");
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await rich.locator("b").evaluate((element) => {
      element.style.display = "none";
    });
    await expect(badge).not.toHaveAttribute("data-kind", "spelling");
    await rich.locator("b").evaluate((element) => {
      element.style.display = "";
    });
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await rich.evaluate((element) => {
      element.innerHTML =
        'This is a sent<span style="display:none">PRIVATE_CANARY</span>nce.';
      element.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await rich.focus();
    await expect(badge).toHaveAttribute(
      "data-kind",
      /spelling|grammar|mixed|clean/,
    );
    await badge.click();
    assert.equal(
      await card.locator('.issue-label[data-original="sentnce"]').count(),
      0,
      "proofing never joins words across CSS-hidden content",
    );
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    await page.locator("#shadow textarea").fill("This is a sentnce.");
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await page
      .locator("#shadow textarea")
      .evaluate((element) => element.setAttribute("autocomplete", "username"));
    await expect(badge).toHaveCount(0);

    await field.fill("This is a sentnce. This is a apple. ".repeat(12));
    await expect(badge.locator(".badge-count")).toHaveText("24");
    await page
      .getByRole("heading", { name: "Writing review", exact: true })
      .hover();
    const compactBounds = await badge.boundingBox();
    if (compactBounds) {
      const editorBounds = await field.boundingBox();
      assert.ok(
        compactBounds.x >= editorBounds.x &&
          compactBounds.x + compactBounds.width <=
            editorBounds.x + editorBounds.width &&
          compactBounds.y >= editorBounds.y &&
          compactBounds.y + compactBounds.height <=
            editorBounds.y + editorBounds.height,
        "a full textarea never moves the indicator outside its field",
      );
      await badge.hover();
      assert.deepEqual(
        await badge.boundingBox(),
        compactBounds,
        "hover never expands the compact hit target across text or host controls",
      );
    }
    await field.press("Alt+Enter");
    await expect(card.locator(".issue-row")).toHaveCount(24);
    const geometry = await card.locator(".review-list").evaluate((element) => ({
      client: element.clientHeight,
      scroll: element.scrollHeight,
    }));
    assert.ok(
      geometry.scroll > geometry.client,
      "issue list scrolls, not the action footer",
    );
    await card.locator(".review-list").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(card.getByRole("switch")).toBeVisible();
    assert.equal(await worker.evaluate(() => globalThis.marginNetwork), 0);
    if (process.env.EXTENSION_SCREENSHOTS) {
      await mkdir(process.env.EXTENSION_SCREENSHOTS, { recursive: true });
      await page.screenshot({
        path: join(process.env.EXTENSION_SCREENSHOTS, "margin-overview.png"),
      });
    }
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/panel.html`);
    await panel.getByRole("button", { name: "Writing", exact: true }).click();
    await expect(
      panel.getByRole("button", { name: "Writing settings", exact: true }),
    ).toBeVisible();
    await expect(panel.locator("#writing-site-review")).toContainText(
      "Choose a text field",
    );
    await page.bringToFront();
    const current = await panel.evaluate(async () => {
      const { id } = await chrome.windows.getCurrent();
      return chrome.runtime.sendMessage({
        kind: "writingReviewGet",
        windowId: id,
      });
    });
    assert.equal(current.ok, true);
    assert.equal(
      current.data.issues.length,
      24,
      "trusted panel reads only the active field",
    );
    const toggle = async (action) =>
      panel.evaluate(
        async ({ state, action }) => {
          const { id } = await chrome.windows.getCurrent();
          return chrome.runtime.sendMessage({
            kind: "writingReviewAction",
            windowId: id,
            payload: {
              editorId: state.editorId,
              revision: state.revision,
              action,
            },
          });
        },
        { state: current.data, action },
      );
    const paused = await toggle("pause");
    assert.equal(paused.data.phase, "paused");
    await expect(panel.locator("#writing-site-review")).toContainText(
      "Off here",
    );
    await page.locator("#subject").fill("A new message.");
    await toggle("pause");
    await expect(page.locator(".badge")).not.toHaveAttribute(
      "aria-label",
      /Off here/,
    );
    await expect(page.locator("#subject")).toHaveValue("A new message.");
    await expect(panel.locator("#writing-site-review")).toContainText(
      "No issues found",
    );
    const a11y = await new AxeBuilder({ page: panel }).analyze();
    assert.deepEqual(
      a11y.violations.map((issue) => issue.id),
      [],
    );
    await field.focus();
    await field.press("Alt+Enter");
    await card.getByRole("switch", { name: "Checking in this field" }).check();
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    await field.fill("This is a sentnce. This is a apple.");
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(badge).toBeVisible();
    if (process.env.EXTENSION_SCREENSHOTS)
      await page.screenshot({
        path: join(
          process.env.EXTENSION_SCREENSHOTS,
          "margin-indicator-390.png",
        ),
        clip: await field.boundingBox(),
      });
    await badge.click();
    await card
      .locator(
        '.issue-label[data-original="sentnce"][data-category="spelling"]',
      )
      .click();
    const narrow = await new AxeBuilder({ page }).analyze();
    assert.deepEqual(
      narrow.violations.map((issue) => issue.id),
      [],
    );
    for (const width of [280, 320, 390, 768]) {
      await panel.setViewportSize({ width, height: 480 });
      await page.bringToFront();
      await expect(panel.locator("#writing-site-review")).toContainText(
        "2 issues",
      );
      assert.equal(
        await panel.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
        `no sidebar overflow at ${width}`,
      );
    }
    if (process.env.EXTENSION_SCREENSHOTS) {
      await panel.setViewportSize({ width: 320, height: 480 });
      await panel.screenshot({
        path: join(process.env.EXTENSION_SCREENSHOTS, "margin-sidebar-320.png"),
      });
      await page.screenshot({
        path: join(process.env.EXTENSION_SCREENSHOTS, "margin-detail-390.png"),
      });
      await page.screenshot({
        path: join(process.env.EXTENSION_SCREENSHOTS, "margin-menu-390.png"),
        clip: await card.boundingBox(),
      });
      await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
      await page.addStyleTag({
        content:
          "@media(prefers-color-scheme:dark){:root{color-scheme:dark}body{background:#191c1a;color:#edf2e8}textarea,input,[contenteditable]{background:#222624;color:#edf2e8;border-color:#5a705d}}",
      });
      await page.screenshot({
        path: join(
          process.env.EXTENSION_SCREENSHOTS,
          "margin-detail-dark-390.png",
        ),
      });
    }
    await card
      .getByRole("button", { name: "Close writing suggestions" })
      .click();
    await page.addStyleTag({
      content:
        "@media(prefers-color-scheme:dark){:root{color-scheme:dark}body{background:#191c1a;color:#edf2e8}textarea,input,[contenteditable]{background:#222624;color:#edf2e8;border-color:#5a705d}}",
    });
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      for (const width of [320, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        for (const [kind, text] of [
          [
            "spelling",
            "This is a sentnce. This is a sentnce. This is a apple.",
          ],
          ["grammar", "This is a sentnce. This is a apple. This is a apple."],
          ["clean", "This is a sentence."],
          ["paused", "This is a sentence."],
        ]) {
          if (kind === "paused") {
            await badge.click();
            await card
              .getByRole("switch", { name: "Checking in this field" })
              .uncheck();
            await card
              .getByRole("button", { name: "Close writing suggestions" })
              .click();
          } else await field.fill(text);
          await expect(badge).toHaveAttribute(
            "data-kind",
            kind === "paused" ? "neutral" : kind,
          );
          await expect(badge.locator("svg")).toHaveAttribute("data-icon", kind);
          await expect(badge).toBeVisible();
          const ink =
            theme === "dark"
              ? {
                  spelling: "rgb(255, 180, 171)",
                  grammar: "rgb(255, 208, 138)",
                  clean: "rgb(182, 213, 173)",
                  paused: "rgb(181, 195, 180)",
                }
              : {
                  spelling: "rgb(180, 35, 24)",
                  grammar: "rgb(154, 77, 0)",
                  clean: "rgb(36, 99, 59)",
                  paused: "rgb(105, 115, 105)",
                };
          await expect(badge).toHaveCSS("color", ink[kind]);
          // Results update before the scheduled layout frame. Wait for the
          // resize-handle inset before measuring hover stability.
          const right = await field.evaluate(
            (element) =>
              element.getBoundingClientRect().left +
              element.clientLeft +
              element.clientWidth -
              18,
          );
          await expect
            .poll(async () => {
              const box = await badge.boundingBox();
              return box ? Math.abs(box.x + box.width - right) < 0.1 : false;
            })
            .toBe(true);
          const hostBox = await field.boundingBox(),
            badgeBox = await badge.boundingBox();
          assert.ok(
            badgeBox.x >= hostBox.x &&
              badgeBox.y >= hostBox.y &&
              badgeBox.x + badgeBox.width <= hostBox.x + hostBox.width &&
              badgeBox.y + badgeBox.height <= hostBox.y + hostBox.height,
            `${theme} ${kind} stays inside at ${width}px`,
          );
          if (width === 390) {
            await badge.hover();
            assert.deepEqual(
              await badge.boundingBox(),
              badgeBox,
              "hover changes no geometry",
            );
            await page.mouse.move(0, 0);
            if (process.env.EXTENSION_SCREENSHOTS)
              await page.screenshot({
                path: join(
                  process.env.EXTENSION_SCREENSHOTS,
                  `indicator-${kind}-${theme}-390.png`,
                ),
                clip: hostBox,
                caret: "initial",
              });
            const audit = await new AxeBuilder({ page }).analyze();
            assert.deepEqual(
              audit.violations.map((issue) => issue.id),
              [],
              `${theme} ${kind} accessibility`,
            );
          }
        }
        // Axe temporarily changes host styles; a paused placement proof may be
        // invalidated. Resume through the supported keyboard recovery instead.
        await field.press("Alt+Enter");
        await card
          .getByRole("switch", { name: "Checking in this field" })
          .check();
        await card
          .getByRole("button", { name: "Close writing suggestions" })
          .click();
      }
    }
    await page.emulateMedia({ forcedColors: "active" });
    await field.fill("This is a sentnce.");
    await expect(badge).toHaveAttribute("data-kind", "spelling");
    await expect(badge.locator("svg")).toBeVisible();
    await expect(badge).toHaveCSS("border-top-width", "1px");
    await badge.focus();
    await badge.press("ArrowRight");
    await expect(badge).toBeFocused();
    await expect(badge).toHaveCSS("outline-style", "solid");
    await badge.press("Enter");
    await expect(card).toBeVisible();
    await card.press("Escape");
    await expect(badge).toBeFocused();
  } finally {
    await context.close();
  }
});
