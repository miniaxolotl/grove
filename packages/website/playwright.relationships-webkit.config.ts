import { defineConfig, devices } from "@playwright/test";
import config from "./playwright.config";
import { fixtureServers } from "./playwright.fixtures";

export default defineConfig({
  ...config,
  outputDir: "test-results/relationships-webkit",
  testMatch: "workspace.spec.ts",
  grep: /connection evidence|notebook context and graph|connections recover from failed/,
  use: { ...config.use, ...devices["iPhone 13"], browserName: "webkit" },
  webServer: fixtureServers.dashboard,
});
