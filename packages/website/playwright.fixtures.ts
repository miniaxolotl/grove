import { devices, type PlaywrightTestConfig } from "@playwright/test";

const port = Number(process.env.WEBSITE_TEST_PORT || 4372);
const sharingPort = process.env.SHARING_TEST_PORT || 4378;

export const browserDefaults = {
  testDir: "./tests",
  testIgnore: "**/unit/**",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...devices["Desktop Chrome"],
  },
} satisfies PlaywrightTestConfig;

export const fixtureServers = {
  sharing: {
    command: "node tests/fixtures/sharing-server.mjs",
    url: `http://127.0.0.1:${sharingPort}/health`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
  website: {
    command: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${port}`,
    env: {
      GROVE_API_URL: `http://127.0.0.1:${sharingPort}`,
      // Nonexistent instance: configured auth boundaries without credentials.
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("clerk-isolation.clerk.accounts.dev$").toString("base64")}`,
    },
    url: browserDefaults.use.baseURL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
  dashboard: {
    command: "node tests/fixtures/dashboard-server.mjs",
    url: `http://127.0.0.1:${process.env.DASHBOARD_TEST_PORT || 3101}`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
  router: {
    command: `pnpm exec next build tests/fixtures/router-app --webpack && pnpm exec next start tests/fixtures/router-app --port ${process.env.ROUTER_TEST_PORT || 4379}`,
    url: `http://127.0.0.1:${process.env.ROUTER_TEST_PORT || 4379}/app`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
} satisfies Record<string, NonNullable<PlaywrightTestConfig["webServer"]>>;

export const webkitDefaults = {
  ...browserDefaults,
  retries: 0,
  use: {
    ...browserDefaults.use,
    ...devices["iPhone 13"],
    browserName: "webkit",
  },
  webServer: fixtureServers.dashboard,
} satisfies PlaywrightTestConfig;
