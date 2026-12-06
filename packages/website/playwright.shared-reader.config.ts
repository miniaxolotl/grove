import { defineConfig, devices } from "@playwright/test";
import config from "./playwright.config";
import { fixtureServers } from "./playwright.fixtures";

export default defineConfig({
  ...config,
  testMatch: [
    "shared-reader.spec.ts",
    "sharing.spec.ts",
    "shared-discussions.spec.ts",
  ],
  outputDir: "test-results/shared-reader",
  use: {
    ...config.use,
    ...(process.env.READER_WEBKIT ? devices["iPhone 13"] : {}),
    browserName: process.env.READER_WEBKIT ? "webkit" : "chromium",
  },
  webServer: [fixtureServers.sharing, fixtureServers.website],
});
