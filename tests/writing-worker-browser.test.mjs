/* global Worker, setTimeout, clearTimeout */
import process from "node:process";
import { URL } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";

const root = resolve(import.meta.dirname, "..");
const require = createRequire(join(root, "packages/website/package.json"));
const { chromium } = require("@playwright/test");
const run = promisify(execFile);

test(
  "built web and packaged workers preserve regional corrections under a self-only CSP",
  { timeout: 90000 },
  async () => {
    const directory = await mkdtemp(
      join(
        process.env.CI ? tmpdir() : "/tmp/opencode",
        "grove-regional-workers-",
      ),
    );
    // Build before browser execution, never against an unrelated preview server.
    await run(process.execPath, ["scripts/build-web-proofing.mjs"], {
      cwd: root,
    });
    await run(
      process.execPath,
      ["scripts/build-browser-extension.mjs", "--outdir", directory],
      { cwd: root },
    );
    const manifest = JSON.parse(
      await readFile(join(root, "lib/shared/data/writing/manifest.json")),
    );
    const requests = [];
    const server = createServer(async (request, response) => {
      requests.push(request.url);
      if (request.method !== "GET") {
        requests.push("unexpected-method");
        response.writeHead(405).end();
        return;
      }
      response.setHeader(
        "Content-Security-Policy",
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'",
      );
      if (request.url === "/") {
        response
          .writeHead(200, { "content-type": "text/html" })
          .end("<title>Local worker fixture</title>");
        return;
      }
      const url = new URL(request.url, "http://fixture");
      const extension = url.pathname.startsWith("/extension/");
      const base = extension
        ? join(directory, "chrome")
        : join(root, "packages/website/public/proofing");
      const file = resolve(
        base,
        url.pathname.replace(/^\/(extension|proofing)\//, ""),
      );
      if (!file.startsWith(base + "/")) {
        response.writeHead(404).end();
        return;
      }
      try {
        response
          .writeHead(200, {
            "content-type": file.endsWith(".js")
              ? "text/javascript"
              : "application/octet-stream",
          })
          .end(await readFile(file));
      } catch {
        response.writeHead(404).end();
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    let browser;
    try {
      browser = await chromium.launch({ headless: true });
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}`);
      for (const entry of [
        "/proofing/worker.js?wasm=/proofing/harper.wasm",
        "/extension/harper-worker.js?wasm=/extension/harper.wasm",
      ]) {
        const passed = await page.evaluate(
          async ({ entry, assets }) => {
            const worker = new Worker(entry, { type: "module" });
            const settings = {
              language: "en",
              enabled: true,
              spelling: true,
              grammar: true,
              aiRewrites: true,
              automatic: true,
              highlights: true,
              rules: {
                brackets: true,
                quotes: true,
                articles: true,
                repetition: true,
                spacing: true,
                capitalization: true,
                redundancy: true,
                agreement: true,
                plurals: true,
                confusion: true,
              },
              words: [],
            };
            let sequence = 0;
            try {
              for (const [locale, text, replacement] of [
                ["en-US", "The coluor is wrong.", "color"],
                ["en-CA", "The coluor is wrong.", "colour"],
                ["en-GB", "The coluor is wrong.", "colour"],
                ["en-AU", "The coluor is wrong.", "colour"],
                ["fr-FR", "L’ordinnateur est prêt.", "ordinateur"],
                ["fr-CA", "L’ordinnateur est prêt.", "ordinateur"],
                ["fr-BE", "L’ordinnateur est prêt.", "ordinateur"],
                ["fr-CH", "L’ordinnateur est prêt.", "ordinateur"],
                [
                  "de-DE",
                  "Die Krankenversicherunng hilft.",
                  "Krankenversicherung",
                ],
                [
                  "de-AT",
                  "Die Krankenversicherunng hilft.",
                  "Krankenversicherung",
                ],
                ["de-CH", "Die Straße ist breit.", "Strasse"],
                ["en-NZ", "The coluor is wrong.", "colour"],
                ["en-ZA", "The coluor is wrong.", "colour"],
                ["en-US", "We is ready.", "are"],
              ]) {
                const id = ++sequence;
                const reply = await new Promise((resolve, reject) => {
                  const timer = setTimeout(
                    () => reject(new Error("Local worker deadline")),
                    20000,
                  );
                  worker.onmessage = ({ data }) => {
                    if (data.id === id) {
                      clearTimeout(timer);
                      resolve(data);
                    }
                  };
                  worker.onerror = (error) => {
                    clearTimeout(timer);
                    reject(new Error(error.message));
                  };
                  worker.postMessage({
                    type: "check",
                    id,
                    locale,
                    text,
                    settings,
                    assets,
                  });
                });
                if (
                  reply.assets !== assets ||
                  reply.result?.language !== locale.slice(0, 2) ||
                  !reply.result.issues.some((issue) =>
                    issue.replacements.includes(replacement),
                  )
                )
                  throw new Error(`Missing regional correction: ${locale}`);
              }
              return sequence;
            } finally {
              worker.terminate();
            }
          },
          { entry, assets: manifest.revision },
        );
        assert.equal(passed, 14);
      }
      assert.deepEqual(errors, []);
      assert.ok(
        requests.every(
          (path) =>
            path === "/" ||
            /^\/(?:proofing|extension)\/(?:[\w.-]+(?:\?wasm=\/(?:proofing|extension)\/harper\.wasm)?|dictionaries\/[a-f0-9]+\/[\w.-]+\.gz)$/.test(
              path,
            ),
        ),
      );
    } finally {
      await browser?.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },
);
