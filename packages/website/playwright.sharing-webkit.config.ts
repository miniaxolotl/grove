import { defineConfig, devices } from "@playwright/test";
import config from "./playwright.config";
import { fixtureServers } from "./playwright.fixtures";

export default defineConfig({
  ...config,
  outputDir: "test-results/sharing-webkit",
  testMatch: ["sharing.spec.ts", "workspace.spec.ts"],
  grep: /configured authentication|public note|shared notebook|saved edits are live|missing links|timed sharing|an open sharing dialog/,
  use: { ...config.use, ...devices["iPhone 13"], browserName: "webkit" },
  webServer: [
    fixtureServers.sharing,
    fixtureServers.website,
    fixtureServers.dashboard,
  ],
});
