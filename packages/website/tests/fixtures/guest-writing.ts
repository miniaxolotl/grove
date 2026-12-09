import { expect, type Page } from "@playwright/test";

export function expectWritingResult(page: Page, text: string) {
  const form = page.locator(".guest-writing-form");
  const status = form
    .getByRole("status")
    .and(form.getByText(text, { exact: true }));
  return expect(status).toBeVisible({ timeout: 30_000 });
}
