import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";
import { fixtureServers } from "./playwright.fixtures";

// These connection/hosted-chat components use only the dashboard fixture.
export default defineConfig({
  ...base,
  testMatch: ["hosted-chat.spec.ts", "connect.spec.ts"],
  webServer: fixtureServers.dashboard,
  use: { ...base.use, ...devices["iPhone 13"], browserName: "webkit" },
});
