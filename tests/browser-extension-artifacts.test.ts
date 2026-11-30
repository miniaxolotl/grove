import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createContext, runInContext } from "node:vm";
import { transform } from "esbuild";
import { unzipSync } from "fflate";
import writingManifest from "../lib/shared/data/writing/manifest.json" with { type: "json" };

const root = resolve(import.meta.dirname, "..");
const exec = promisify(execFile);

test("custom-port Firefox builds use supported hostname permissions and retain exact-port CSP and runtime hosts", async () => {
  const directory = await mkdtemp(
    join(process.env.CI ? tmpdir() : "/tmp/opencode", "grove-browser-ports-"),
  );
  await exec(
    process.execPath,
    [
      join(root, "scripts/build-browser-extension.mjs"),
      "--outdir",
      directory,
      "--apiOrigin",
      "https://localhost:4410",
      "--issuer",
      "https://localhost:4412",
    ],
    { cwd: root },
  );
  for (const target of ["chrome", "firefox", "edge"]) {
    const manifest = JSON.parse(
      await readFile(join(directory, target, "manifest.json"), "utf8"),
    );
    assert.deepEqual(
      manifest.host_permissions,
      target === "firefox"
        ? ["https://localhost/*", "http://*/*", "https://*/*"]
        : [
            "https://localhost:4410/*",
            "https://localhost:4412/*",
            "http://*/*",
            "https://*/*",
          ],
    );
    assert.ok(
      manifest.content_security_policy.extension_pages.includes(
        "connect-src 'self' https://localhost:4410 https://localhost:4412;",
      ),
    );
    assert.ok(
      !manifest.content_security_policy.extension_pages.includes("localhost:*"),
    );
  }
});

test("browser packages preserve the isolated core, reproducible ZIPs, licenses and restricted manifests", async () => {
  const script = join(root, "scripts/build-browser-extension.mjs");
  assert.ok(existsSync(script), "the browser-only build must exist");
  const base = process.env.CI ? tmpdir() : "/tmp/opencode";
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(join(base, "grove-browser-core-"));
  const build = async (name: string) => {
    const outdir = join(directory, name);
    await exec(process.execPath, [script, "--outdir", outdir], { cwd: root });
    return {
      outdir,
      code: await readFile(join(outdir, "core.js"), "utf8"),
      report: JSON.parse(
        await readFile(join(outdir, "core.build.json"), "utf8"),
      ),
    };
  };
  const artifact = await build("first");
  assert.equal(artifact.report.kind, "internal-browser-core");
  assert.deepEqual(artifact.report.targets, ["chrome", "firefox", "edge"]);
  assert.deepEqual(artifact.report.imports, []);
  assert.equal(
    artifact.report.sha256,
    createHash("sha256").update(artifact.code).digest("hex"),
  );
  assert.equal(artifact.report.bytes, Buffer.byteLength(artifact.code));
  assert.ok(artifact.report.inputs.length > 0);
  assert.ok(
    artifact.report.inputs.every((file: string) =>
      /^(packages\/browser-extension\/src\/|lib\/shared\/src\/|node_modules\/.*\/zod\/)/.test(
        file,
      ),
    ),
    "browser bundle may only include reviewed core, shared contracts and Zod",
  );
  assert.ok(
    !/node:|process\.env|createRequire|@sentry|posthog|fetch\(/.test(
      artifact.code,
    ),
  );
  assert.deepEqual((await readdir(artifact.outdir)).sort(), [
    "chrome",
    "core.build.json",
    "core.js",
    "edge",
    "firefox",
    "grove-chrome.zip",
    "grove-edge.zip",
    "grove-firefox.zip",
    "packages.build.json",
  ]);
  const second = await build("second");
  const reports = JSON.parse(
    await readFile(join(artifact.outdir, "packages.build.json"), "utf8"),
  ) as { target: string; inputs: string[] }[];
  const slim = await readFile(
    join(
      root,
      "lib/shared/node_modules/harper.js/dist/harper_wasm_slim_bg.wasm",
    ),
  );
  for (const target of ["chrome", "firefox", "edge"]) {
    const zip = await readFile(join(artifact.outdir, `grove-${target}.zip`));
    assert.deepEqual(
      zip,
      await readFile(join(second.outdir, `grove-${target}.zip`)),
    );
    const files = unzipSync(zip);
    const dictionaryRoot = `dictionaries/${writingManifest.revision}`;
    for (const entry of writingManifest.files) {
      const bytes = files[`${dictionaryRoot}/${entry.file}`];
      assert.ok(bytes, `missing licensed writing asset: ${entry.file}`);
      assert.equal(
        createHash("sha256").update(bytes).digest("hex"),
        entry.sha256,
      );
    }
    const manifest = JSON.parse(
      new TextDecoder().decode(files["manifest.json"]),
    );
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.homepage_url, "https://grovenote.app");
    const { browserVersions } = JSON.parse(
      await readFile(
        join(root, "packages/browser-extension/package.json"),
        "utf8",
      ),
    );
    assert.equal(
      manifest.version,
      browserVersions === undefined
        ? artifact.report.sourceVersion
        : browserVersions[target],
    );
    assert.equal(manifest.name, "Grove: Grammar Checker & Study Notes");
    assert.equal(
      manifest.description,
      "Check grammar and spelling as you write. Save and find study notes in your browser.",
    );
    assert.deepEqual(
      manifest.icons,
      Object.fromEntries(
        [96, 128, 300, 512].map((size) => [size, `icons/store-${size}.png`]),
      ),
      "listing icons must use the dedicated marketing-kit exports",
    );
    assert.equal(manifest.action.default_icon, "icons/store-128.png");
    const iconSource = JSON.parse(
      await readFile(
        join(root, "packages/browser-extension/assets/icons/source.json"),
        "utf8",
      ),
    );
    for (const [name, expected] of Object.entries(iconSource.files)) {
      const { sha256, size } = expected as { sha256: string; size?: number };
      const bytes = files[`icons/${name}`];
      assert.ok(bytes, `missing approved icon ${name}`);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256);
      if (size) {
        const png = Buffer.from(bytes);
        assert.deepEqual(
          png.subarray(0, 8),
          Buffer.from("89504e470d0a1a0a", "hex"),
        );
        assert.equal(png.readUInt32BE(16), size);
        assert.equal(png.readUInt32BE(20), size);
        assert.equal(png[25], 6, `${name} must retain its RGBA transparency`);
      }
    }
    assert.deepEqual(manifest.host_permissions, [
      "https://api.grovenote.app/*",
      "https://clerk.grovenote.app/*",
      "http://*/*",
      "https://*/*",
    ]);
    assert.equal(manifest.incognito, "not_allowed");
    assert.ok(
      !manifest.web_accessible_resources && !manifest.externally_connectable,
    );
    assert.ok(
      manifest.permissions.includes("tabs") &&
        manifest.permissions.includes("scripting"),
    );
    assert.equal(manifest.optional_host_permissions, undefined);
    assert.deepEqual(manifest.content_scripts, [
      {
        matches: ["http://*/*", "https://*/*"],
        js: ["content.js"],
        run_at: "document_idle",
        all_frames: false,
      },
    ]);
    assert.ok(
      manifest.content_security_policy.extension_pages.includes(
        "object-src 'none'",
      ),
    );
    const csp = manifest.content_security_policy.extension_pages;
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval';/);
    assert.match(csp, /worker-src 'self';/);
    assert.doesNotMatch(csp, /'unsafe-(?:eval|inline)'|blob:|data:/);
    assert.equal(
      manifest.permissions.includes("offscreen"),
      target !== "firefox",
    );
    assert.deepEqual(
      Object.keys(files).filter((name) => name.endsWith(".wasm")),
      ["harper.wasm"],
    );
    assert.ok(WebAssembly.validate(new Uint8Array(files["harper.wasm"])));
    assert.equal(
      Buffer.compare(files["harper.wasm"], slim),
      0,
      "package the pinned slim binary unchanged",
    );
    const inputs = reports.find((report) => report.target === target)!.inputs;
    assert.ok(inputs.includes("lib/shared/src/writing-harper-worker.ts"));
    assert.ok(
      inputs.every(
        (input) =>
          !/(?:^|[/@])nspell(?:[/@]|$)|dictionary-en|writing-dictionary\.ts|BinaryInlined\.js|emscripten-wasm-loader/.test(
            input,
          ),
      ),
      "no legacy checker or duplicate inlined WASM",
    );
    const background = new TextDecoder().decode(files["background.js"]);
    assert.match(background, /\/v1\/browser\/proofing\/check/);
    assert.match(background, /\/v1\/browser\/proofing\/consent/);
    for (const name of ["content.js", "panel.js"])
      assert.doesNotMatch(
        new TextDecoder().decode(files[name]),
        /\/v1\/browser\/proofing\//,
        "only the trusted background makes authenticated proofing requests",
      );
    for (const [name, bytes] of Object.entries(files))
      if (name.endsWith(".js"))
        assert.doesNotMatch(
          new TextDecoder().decode(bytes),
          /https?:\/\/(?:languagetool|api\.languagetool\.)/,
          "no browser talks directly to a private or public LT endpoint",
        );
    const notices = new TextDecoder().decode(files["THIRD-PARTY-NOTICES.txt"]);
    assert.match(notices, /harper\.js 3\.2\.0/);
    assert.doesNotMatch(notices, /dictionary-en|\bnspell\b/);
    assert.match(notices, /Hunspell native 1\.6\.2/);
    if (target === "firefox") {
      assert.deepEqual(
        manifest.action.theme_icons,
        [16, 20, 24, 32, 40, 48, 64, 96].map((size) => ({
          light: `icons/light-${size}.png`,
          dark: `icons/dark-${size}.png`,
          size,
        })),
      );
      assert.equal(manifest.sidebar_action.default_icon, "icons/store-128.png");
      assert.deepEqual(manifest.background, { scripts: ["background.js"] });
      assert.equal(manifest.sidebar_action.default_panel, "panel.html");
      assert.ok(manifest.browser_specific_settings.gecko.id);
    } else {
      assert.equal(manifest.action.theme_icons, undefined);
      assert.equal(manifest.background.service_worker, "background.js");
      assert.equal(manifest.side_panel.default_path, "panel.html");
    }
    for (const required of [
      "background.js",
      "panel.js",
      "content.js",
      "harper-worker.js",
      "panel.html",
      "panel.css",
      "wordmark.svg",
      "icons/store-128.png",
      "space-grotesk-400.woff2",
      "space-grotesk-OFL.txt",
      "GROVE-LICENSE.txt",
      "lucide-LICENSE.txt",
      "THIRD-PARTY-NOTICES.txt",
    ])
      assert.ok(files[required], required);
    assert.equal(
      new TextDecoder().decode(files["lucide-LICENSE.txt"]),
      await readFile(
        join(root, "packages/browser-extension/assets/lucide-LICENSE.txt"),
        "utf8",
      ),
      `${target}: preserve both Lucide and Feather icon notices`,
    );
    const js = new TextDecoder().decode(files["background.js"]);
    for (const origin of [
      "https://api.grovenote.app",
      "https://grovenote.app",
      "https://clerk.grovenote.app",
    ])
      assert.ok(js.includes(origin), `${target}: missing ${origin}`);
    assert.doesNotMatch(js, /https:\/\/(api|clerk)\.usegrove\.cloud/);
    assert.ok(!/node:|createRequire|process\.env|@sentry|posthog/.test(js));
    const panel = new TextDecoder().decode(files["panel.js"]);
    assert.ok(
      !/\.(?:innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(/.test(panel),
      "the formatted reader must not bundle an HTML injection sink, even for entity decoding",
    );
  }
  assert.equal(
    second.code,
    artifact.code,
    "build output must not depend on output location/time",
  );

  // Run the bundled exports without Node globals, DOM, credentials or fetch.
  // This validates the internal core only, not native extension installation.
  const transformed = await transform(artifact.code, {
    format: "iife",
    globalName: "GroveCore",
  });
  const context = createContext(
    { URL, URLSearchParams },
    {
      codeGeneration: { strings: false, wasm: false },
    },
  );
  assert.throws(
    () => runInContext("new Function('return 1')()", context),
    /Code generation from strings disallowed/,
  );
  const core = runInContext(`${transformed.code}\nGroveCore`, context, {
    timeout: 5000,
  });
  assert.equal(
    core.normalizeWebUrl("https://example.com/?id=1&utm_source=test"),
    "https://example.com/?id=1",
  );
  assert.equal(core.formatWebCapture({ text: "A note" }), "A note");
  assert.equal(core.browserProfile("firefox").panelApi, "sidebarAction");
  assert.equal(typeof core.createCaptureDraft, "function");
  const now = 1;
  const scope = {
    origin: "https://api.example.com",
    accountId: "00000000-0000-4000-a000-000000000001",
    connectionId: "00000000-0000-4000-a000-000000000002",
  };
  const draft = core.createCaptureDraft({
    scope,
    text: "Sandbox note",
    projectId: null,
    now,
  });
  const prepared = core.prepareCaptureSave(
    draft,
    scope,
    "00000000-0000-4000-a000-000000000003",
    now,
  );
  assert.equal(prepared.save.request.content, "Sandbox note");
});

test("root build and quality scripts include the private browser package", async () => {
  const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  assert.ok(pkg.scripts.lint.includes("packages/browser-extension/src"));
  assert.ok(
    pkg.scripts["test:artifacts"].includes(
      "browser-extension-artifacts.test.ts",
    ),
  );
  assert.ok(
    existsSync(join(root, "packages/browser-extension/dist/core.js")),
    "run pnpm build before artifacts",
  );
  const browser = JSON.parse(
    await readFile(
      join(root, "packages/browser-extension/package.json"),
      "utf8",
    ),
  );
  assert.equal(browser.private, true);
  assert.equal(
    browser.version,
    undefined,
    "no independent product version authority",
  );
});
