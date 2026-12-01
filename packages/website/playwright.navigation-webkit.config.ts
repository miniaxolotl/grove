import { defineConfig } from "@playwright/test";
import { webkitDefaults } from "./playwright.fixtures";

// Existing regressions for the shared navigation and modal-focus contracts.
export default defineConfig({
  ...webkitDefaults,
  grep: /sidebar remains|stable note tools at (320|390)px|viewer tasks keep|first autosave|autosave retries|focus mode switches|command selection survives|workspace shortcuts respect|note search shares|conversation history at (320|390)px|malformed chat links|paused test clocks|held background revalidation/,
});
