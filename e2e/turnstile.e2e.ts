import { expect, test } from "@playwright/test";
import { newAccount, submitPassword } from "./helpers";

// A content blocker or a dead connection stops Turnstile's script. The form
// used to sit there with no way to send it, and the failure surfaced only as
// an "unhandled rejection" crash report.
test("a blocked security check says why, and works after Try again", async ({ page, context }) => {
  const { email, handle } = await newAccount("ts");
  const block = (route: { abort: (e: string) => Promise<void> }) => route.abort("blockedbyclient");
  await context.route("https://challenges.cloudflare.com/**", block);
  await page.goto("/login");
  await expect(page.getByRole("alert")).toContainText(/security check didn't load/i, { timeout: 20_000 });

  await context.unroute("https://challenges.cloudflare.com/**", block);
  await page.getByRole("button", { name: /try again/i }).click();
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 20_000 });
  await submitPassword(page, email);
  await expect(page.getByRole("heading", { name: new RegExp(handle) })).toBeVisible({ timeout: 20_000 });
});
