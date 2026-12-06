import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { fixtureServers, webkitDefaults } from "./playwright.fixtures";
import workspace from "./playwright.webkit.config";
import navigation from "./playwright.navigation-webkit.config";
import search from "./playwright.search-webkit.config";
import history from "./playwright.history-webkit.config";
import stable from "./playwright.stable-webkit.config";
import ask from "./playwright.ask-webkit.config";
import relationships from "./playwright.relationships-webkit.config";
import sharing from "./playwright.sharing-webkit.config";
import readers from "./playwright.shared-reader.config";

// Reuse the focused selectors, not another list of test titles. File-specific
// selectors stay file-specific so their words cannot select unrelated cases.
function union(...configs: PlaywrightTestConfig[]) {
  const patterns = configs.flatMap((config) =>
    config.grep ? [config.grep].flat() : [],
  );
  return new RegExp(
    patterns.map((pattern) => `(?:${pattern.source})`).join("|"),
  );
}
const dashboard = [workspace, navigation, search, history, stable];

export default defineConfig({
  ...webkitDefaults,
  outputDir: "test-results/qualification-webkit",
  webServer: [
    fixtureServers.sharing,
    fixtureServers.website,
    fixtureServers.dashboard,
  ],
  projects: [
    { name: "speech", testMatch: "speech-player.spec.ts" },
    {
      name: "dependency-sanitizer",
      testMatch: "dependency-sanitizer.spec.ts",
    },
    {
      name: "ask-reuse",
      testMatch: "ask-reuse.spec.ts",
    },
    {
      name: "writing",
      testMatch: ["writing.spec.ts", "enhanced-writing.spec.ts"],
    },
    {
      name: "workspace",
      testMatch: "workspace.spec.ts",
      grep: union(...dashboard, ask, relationships, sharing),
    },
    {
      name: "dashboard",
      testIgnore: [
        "**/unit/**",
        "**/speech-player.spec.ts",
        "**/workspace.spec.ts",
        "**/connect.spec.ts",
        "**/hosted-chat.spec.ts",
        "**/sharing.spec.ts",
        "**/shared-reader.spec.ts",
        "**/ask-reuse.spec.ts",
        "**/dependency-sanitizer.spec.ts",
        "**/writing.spec.ts",
        "**/enhanced-writing.spec.ts",
      ],
      grep: union(...dashboard),
    },
    {
      name: "connections",
      testMatch: ["hosted-chat.spec.ts", "connect.spec.ts"],
    },
    {
      name: "public-sharing",
      // Include enhanced readers and all public-sharing cases from the focused
      // reader route; the older sharing grep omits privacy/navigation fallbacks.
      testMatch: readers.testMatch,
    },
  ],
});
