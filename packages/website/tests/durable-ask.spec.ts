import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { Conversation } from "@lib/shared/conversations";
import { fixturePath, catalogResponse } from "./fixtures/notebook-catalog";

const base = `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`;
for (const width of [1440, 768, 390, 320])
  for (const outcome of ["cancel", "complete"])
    test(`durable replies preserve the composer and recover without sending again at ${width}px (${outcome})`, async ({
      page,
    }, info) => {
      await page.setViewportSize({ width, height: 900 });
      let chat: Conversation = {
        id: "00000000-0000-4000-a000-000000000091",
        title: "Garden notes",
        version: 0,
        scope: { includePersonal: true },
        tools: { organize: true, exa: false, tavily: false },
        toolsVersion: 0,
        updatedAt: "2026-12-01T00:00:00Z",
        turns: [],
      };
      let sends = 0,
        stops = 0,
        offline = false;
      await page.route("**/api/grove/**", async (route) => {
        const request = route.request(),
          path = fixturePath(request.url()).replace("/api/grove", "");
        let data: unknown = [];
        if (path === "/me") data = { accountId: "durable-ask-fixture" };
        else if (path === "/ask-tools") data = { defaults: chat.tools };
        else if (path === "/conversations" && request.method() === "POST") {
          chat = { ...chat, id: request.postDataJSON().id };
          data = chat;
        } else if (path === `/conversations/${chat.id}/turns`) {
          sends++;
          const input = request.postDataJSON();
          expect(input.effort).toBe("thorough");
          chat = {
            ...chat,
            version: 1,
            turns: [
              {
                id: input.id,
                question: input.query,
                format: input.format,
                effort: input.effort,
                expectedVersion: 0,
                status: "pending",
                result: null,
                error: null,
                createdAt: chat.updatedAt,
                work: {
                  id: input.id,
                  status: "queued",
                  expiresAt: "2030-01-01T00:00:00Z",
                },
              },
            ],
          };
          return route.fulfill({
            status: 202,
            json: { success: true, data: chat },
          });
        } else if (path.endsWith("/cancel")) {
          stops++;
          chat.turns[0] = {
            ...chat.turns[0],
            status: "failed",
            error: "Reply cancelled.",
            work: { ...chat.turns[0].work!, status: "cancelled" },
          };
          data = chat;
        } else if (path === `/conversations/${chat.id}`) {
          if (offline)
            return route.fulfill({
              status: 503,
              json: {
                success: false,
                error: {
                  code: "unavailable",
                  message: "PRIVATE_FAILURE_CANARY",
                },
              },
            });
          data = chat;
        } else if (path === "/memories/search")
          data = { items: [], nextCursor: null };
        else if (path.endsWith("/documents"))
          data = { version: 0, documents: [] };
        return route.fulfill({
          json: { success: true, data: catalogResponse(request.url(), data) },
        });
      });
      await page.goto(`${base}/app/ask`);
      const composer = page.getByRole("textbox", {
        name: "Ask about your notes",
      });
      await composer.fill("Find garden notes");
      const effort = page.getByRole("combobox", {
        name: "Answer effort",
        exact: true,
      });
      await expect(effort).toContainText("Balanced");
      await effort.click();
      await expect(page.getByRole("option")).toHaveText([
        "Quick",
        "Balanced",
        "Thorough",
      ]);
      await page.screenshot({
        path: info.outputPath(`effort-menu-${width}.png`),
      });
      await page.getByRole("option", { name: "Thorough", exact: true }).click();
      await expect(effort).toBeFocused();
      await expect(composer).toHaveValue("Find garden notes");
      const composerBounds = await page.locator(".ask-composer").boundingBox();
      for (const control of [
        effort,
        page.getByRole("button", { name: "Send question", exact: true }),
        page.getByRole("button", { name: "Markdown input", exact: true }),
      ]) {
        const bounds = await control.boundingBox();
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
          composerBounds!.x + composerBounds!.width,
        );
      }
      await page
        .getByRole("button", { name: "Send question", exact: true })
        .click();
      await expect(
        page.getByText("Reply queued", { exact: true }),
      ).toBeVisible();
      await composer.fill("My next question stays here.");
      await expect(effort).toContainText("Thorough");
      await composer.evaluate((el) => el.setAttribute("data-kept", "composer"));
      const top = await composer.evaluate(
        (el) => el.getBoundingClientRect().top,
      );
      chat.turns[0].work!.status = "processing";
      await page
        .getByRole("button", { name: "Check status", exact: true })
        .click();
      await expect(
        page.getByText("Preparing your reply…", { exact: true }),
      ).toBeVisible();
      await expect(composer).toHaveValue("My next question stays here.");
      expect(
        await composer.evaluate((el) => el.getBoundingClientRect().top),
      ).toBeCloseTo(top, 0);
      offline = true;
      await page
        .getByRole("button", { name: "Check status", exact: true })
        .click();
      await expect(
        page.getByText("Reply status unavailable.", { exact: true }),
      ).toBeVisible({ timeout: 15000 });
      await expect(page.getByText("PRIVATE_FAILURE_CANARY")).toHaveCount(0);
      offline = false;
      await page
        .getByRole("button", { name: "Check status", exact: true })
        .click();
      await expect(
        page.getByText("Preparing your reply…", { exact: true }),
      ).toBeVisible();
      await page.screenshot({ path: info.outputPath(`pending-${width}.png`) });
      if (outcome === "complete") {
        chat.turns[0] = {
          ...chat.turns[0],
          status: "ready",
          work: { ...chat.turns[0].work!, status: "completed" },
          result: {
            message: "Which garden topic would you like to explore?",
            statements: [],
            webStatements: [],
            sources: [],
            proposal: null,
          },
        };
        await page
          .getByRole("button", { name: "Check status", exact: true })
          .click();
        await expect(
          page.getByText("Which garden topic would you like to explore?", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          page.getByRole("log", { name: "Conversation" }),
        ).toBeFocused();
        await expect(composer).toHaveValue("My next question stays here.");
        await expect(composer).toHaveAttribute("data-kept", "composer");
        await expect(effort).toContainText("Thorough");
        expect(sends).toBe(1);
        expect(stops).toBe(0);
        await page.screenshot({
          path: info.outputPath(`completed-${width}.png`),
        });
        return;
      }
      await page
        .getByRole("button", { name: "Stop answer", exact: true })
        .click();
      await expect(
        page.getByText("Reply cancelled.", { exact: true }),
      ).toBeVisible();
      expect(stops).toBe(1);
      expect(sends).toBe(1);
      await expect(composer).toHaveAttribute("data-kept", "composer");
      await expect(composer).toHaveValue("My next question stays here.");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        (
          await new AxeBuilder({ page })
            .include("main")
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze()
        ).violations,
      ).toEqual([]);
      await page.screenshot({
        path: info.outputPath(`cancelled-${width}.png`),
      });
      chat.turns[0] = {
        ...chat.turns[0],
        error:
          "Reply not confirmed. Ask a new question to make another AI request.",
        work: { ...chat.turns[0].work!, status: "uncertain" },
      };
      await page
        .getByRole("button", { name: "Check status", exact: true })
        .click();
      await expect(
        page.getByText(
          "Reply not confirmed. Ask a new question to make another AI request.",
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Check status", exact: true }),
      ).toBeFocused();
      await expect(
        page.getByRole("button", { name: "Try again", exact: true }),
      ).toHaveCount(0);
      await expect(composer).toHaveValue("My next question stays here.");
      expect(sends).toBe(1);
      await page.screenshot({
        path: info.outputPath(`uncertain-${width}.png`),
      });
    });
