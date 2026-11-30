/* global URL, Headers, Response, crypto, console, chrome, document, clients */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";

const require = createRequire(
  new URL("../packages/website/package.json", import.meta.url),
);
const { chromium, expect } = require("@playwright/test");

for (const target of ["chrome", "edge"])
  test(`installed ${target} package starts its worker/panel and saves through real runtime messaging`, async () => {
    const directory = await mkdtemp(
      join(
        process.env.CI ? tmpdir() : "/tmp/opencode",
        "grove-extension-smoke-",
      ),
    );
    const extension = resolve(`packages/browser-extension/dist/${target}`);
    const shipped = JSON.parse(
      await readFile(join(extension, "manifest.json"), "utf8"),
    );
    const context = await chromium.launchPersistentContext(directory, {
      channel: "chromium",
      ignoreDefaultArgs: ["--disable-extensions"],
      headless: true,
      args: [
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
      ],
    });
    let passed = false;
    try {
      await context.tracing.start({ screenshots: true, snapshots: true });
      const worker =
        context.serviceWorkers()[0] ??
        (await context.waitForEvent("serviceworker"));
      const extensionId = new URL(worker.url()).host;
      assert.equal(new URL(worker.url()).pathname, "/background.js");
      const manifest = await worker.evaluate(() =>
        chrome.runtime.getManifest(),
      );
      assert.deepEqual(manifest.side_panel, { default_path: "panel.html" });
      for (const key of [
        "name",
        "version",
        "manifest_version",
        "permissions",
        "host_permissions",
        "side_panel",
      ])
        assert.deepEqual(
          manifest[key],
          shipped[key],
          `${target} installed ${key}`,
        );
      await worker.evaluate(async () => {
        const key = `oauth:https://api.grovenote.app|https://clerk.grovenote.app|${chrome.identity.getRedirectURL()}`;
        await chrome.storage.session.set({
          [`${key}:tokens`]: {
            access_token: "fixture-token",
            token_type: "Bearer",
            expires_in: 3600,
          },
          [`${key}:expires`]: Date.now() + 3600000,
        });
        const notes = [];
        globalThis.smokeCalls = [];
        globalThis.fetch = async (input, init) => {
          const url = new URL(String(input));
          if (url.origin !== "https://api.grovenote.app")
            throw new Error("Unexpected smoke origin");
          if (
            new Headers(init?.headers).get("Authorization") !==
            "Bearer fixture-token"
          )
            throw new Error("Smoke token required");
          const body = init?.body ? JSON.parse(String(init.body)) : {};
          globalThis.smokeCalls.push({ path: url.pathname, body });
          let data;
          if (url.pathname === "/v1/browser/connect")
            data = {
              accountId: "00000000-0000-4000-a000-000000000001",
              connectionId: "00000000-0000-4000-a000-000000000002",
              capabilities: ["memory:read", "memory:write"],
              writingTools: {
                available: false,
                authorized: false,
                consented: false,
                policy: "rewrite-context-v3",
                provider: null,
              },
              grant: {
                personal: true,
                allProjects: false,
                projectIds: [],
                sharingEnabled: false,
              },
            };
          else if (url.pathname === "/v1/tools/notebooks")
            data = { items: [], nextCursor: null };
          else if (
            ["/v1/browser/pages", "/v1/memories/search"].includes(url.pathname)
          )
            data = { items: notes, nextCursor: null };
          else if (url.pathname === "/v1/browser/captures") {
            data = {
              id: crypto.randomUUID(),
              projectId: null,
              content: body.content,
              kind: "fact",
              version: 1,
              status: "active",
              source: { agent: "api" },
              taskId: null,
              expiresAt: null,
              purgeAt: null,
              indexing: "ready",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            notes.push(data);
          } else throw new Error(`Unexpected smoke request ${url.pathname}`);
          return Response.json({ success: true, data });
        };
      });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`chrome-extension://${extensionId}/panel.html`);
      const localState = await page.evaluate(async () =>
        chrome.runtime.sendMessage({
          kind: "writingState",
          windowId: (await chrome.windows.getCurrent()).id,
        }),
      );
      assert.equal(localState.ok, true, localState.error?.message);
      await expect(page.locator("#workspace")).toBeVisible();
      await page.getByRole("button", { name: "Notes", exact: true }).click();
      const content = `Installed ${target} package capture smoke.`;
      await page.locator("#note").fill(content);
      await page.getByRole("button", { name: "Save now", exact: true }).click();
      await expect(page.locator("#save-state")).toHaveText("Saved.");
      const calls = await worker.evaluate(() => globalThis.smokeCalls);
      assert.ok(calls.some((call) => call.path === "/v1/browser/connect"));
      assert.deepEqual(
        calls
          .filter((call) => call.path === "/v1/browser/captures")
          .map((call) => call.body.content),
        [content],
      );
      const check = (text) =>
        page.evaluate(
          async (text) =>
            chrome.runtime.sendMessage({
              kind: "writingCheck",
              windowId: (await chrome.windows.getCurrent()).id,
              accountId: "00000000-0000-4000-a000-000000000001",
              connectionId: "00000000-0000-4000-a000-000000000002",
              payload: { text },
            }),
          text,
        );
      assert.equal((await check("The coluor is wrong.")).ok, true);
      // Emulate an already-open v1 host's reply, but use the real offscreen
      // replacement and MessageChannel path. It must never receive a paragraph.
      await worker.evaluate(() => {
        const match = clients.matchAll.bind(clients);
        let old = true;
        clients.matchAll = async (options) =>
          (await match(options)).map((client) => {
            if (!old || client.url !== chrome.runtime.getURL("offscreen.html"))
              return client;
            return {
              url: client.url,
              postMessage(message, ports) {
                old = false;
                globalThis.staleHostSawText = "text" in message;
                ports[0].postMessage({
                  language: "en",
                  issues: [],
                  complete: true,
                  checkedTo: 0,
                });
                ports[0].close();
              },
            };
          });
      });
      const configureLocale = (locale) =>
        page.evaluate(
          async (locale) =>
            chrome.runtime.sendMessage({
              kind: "writingConfigure",
              windowId: (await chrome.windows.getCurrent()).id,
              payload: { patch: { locale } },
            }),
          locale,
        );
      assert.equal((await configureLocale("fr-CA")).ok, true);
      const french = await check("L’ordinnateur est prêt.");
      assert.equal(french.ok, true, french.error?.message);
      assert.equal(french.data.language, "fr");
      assert.ok(
        french.data.issues.some((issue) =>
          issue.replacements.includes("ordinateur"),
        ),
      );
      assert.equal(
        await worker.evaluate(() => globalThis.staleHostSawText),
        false,
      );
      const guard = await worker.evaluate(
        async () =>
          (await chrome.storage.local.get("writing-browser:en"))[
            "writing-browser:en"
          ],
      );
      assert.equal(guard.settings.enabled, false);
      assert.equal((await configureLocale("en-US")).ok, true);
      // Loading panel.html as a tab alone cannot prove that this package can
      // open its native side panel. Keep that target-specific boundary even
      // when the complete shared journey runs only for the Chrome package.
      await page.evaluate(async () => {
        const window = await chrome.windows.getCurrent();
        chrome.sidePanel.onOpened.addListener((info) => {
          globalThis.smokePanelOpened = info;
        });
        const button = document.createElement("button");
        button.textContent = "Open installed side panel";
        button.onclick = () => {
          void chrome.sidePanel.open({ windowId: window.id }).then(
            () => {
              globalThis.smokePanelResult = "accepted";
            },
            (error) => {
              globalThis.smokePanelResult = error.message;
            },
          );
        };
        document.body.prepend(button);
      });
      await page
        .getByRole("button", { name: "Open installed side panel", exact: true })
        .click();
      await page.waitForFunction(() => globalThis.smokePanelResult);
      assert.equal(
        await page.evaluate(() => globalThis.smokePanelResult),
        "accepted",
      );
      await page.waitForFunction(() => globalThis.smokePanelOpened);
      assert.ok(
        (await page.evaluate(() => globalThis.smokePanelOpened.path)).endsWith(
          "/panel.html",
        ),
      );
      assert.deepEqual(errors, []);
      passed = true;
    } finally {
      await context.tracing.stop(
        passed ? {} : { path: join(directory, "failure.zip") },
      );
      await context.close();
      if (passed) await rm(directory, { recursive: true, force: true });
      else console.error(`Installed ${target} smoke diagnostics: ${directory}`);
    }
  });
