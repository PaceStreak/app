import { expect, test } from "@playwright/test";

// A deploy replaces every hashed file, so a page loaded before it asks for a
// screen's chunk by a name that now 404s. The app reloads into the new build
// once instead of showing "Something broke" (lib/chunks.ts).
test("a screen's chunk gone after a deploy reloads the page instead of failing", async ({ page }) => {
  let failed = 0;
  await page.route(/\/assets\/Login-[\w-]+\.js$/, (route) => {
    if (failed++ === 0) return route.fulfill({ status: 404, body: "" });
    return route.continue();
  });
  await page.goto("/login");
  await expect(page.getByRole("button", { name: /^sign in$/i })).toBeVisible({ timeout: 20_000 });
  expect(failed).toBeGreaterThanOrEqual(2);
  await expect(page.getByText(/PaceStreak was updated|Something broke/)).toHaveCount(0);
});
