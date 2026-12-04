import { defineConfig } from "@playwright/test";
import { webkitDefaults } from "./playwright.fixtures";

export default defineConfig({
  ...webkitDefaults,
  grep: /stable library|global search and command|preferences retain|combined project|shared dropdowns|filtered empty/,
});
