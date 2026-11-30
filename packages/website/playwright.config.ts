import { defineConfig } from "@playwright/test";
import { browserDefaults, fixtureServers } from "./playwright.fixtures";

export default defineConfig({
  ...browserDefaults,
  webServer: [
    fixtureServers.sharing,
    fixtureServers.website,
    fixtureServers.dashboard,
    fixtureServers.router,
  ],
});
