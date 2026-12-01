import { expect, test } from "@playwright/test";
import { API, logRun, newAccount, signIn } from "./helpers";

/** Screens under conditions a phone meets: odd URLs, a delete still unsynced, a failing API. */

test("record history with no record named says so instead of loading forever", async ({ page }) => {
  const { email } = await newAccount("rechist");
  await signIn(page, email);
  await page.goto("/records/history");
  await expect(page.getByText("No record here")).toBeVisible();
  await expect(page.locator(".skeleton")).toHaveCount(0);
});

test("a session deleted offline can't be reopened for editing and brought back by Save", async ({ page, context }) => {
  const { email } = await newAccount("deledit");
  await signIn(page, email);
  // No signal for the API, so the delete stays queued on the device.
  await context.route(`${new URL(API).origin}/**`, (route) => route.abort("internetdisconnected"));
  await logRun(page, "5");
  await page.getByRole("link", { name: /^Run .*5\.00 km/ }).first().click();
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]+$/);
  const detail = page.url();
  await page.getByRole("button", { name: "Delete session" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/history/);
  // The edit screen, as the back or forward button would bring it back.
  await page.goto(`${detail}/edit`);
  await expect(page.getByText("That session isn't on this device.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0);
});

for (const [screen, path, api] of [
  ["gear settings", "/settings/gear", "/v1/gear"],
  ["gym settings", "/settings/gyms", "/v1/gyms"],
  ["a live workout", "/workouts/live", "/v1/library"],
] as const) {
  test(`${screen}, never loaded on this device, says the API is failing instead of loading forever`, async ({ page, context }) => {
    const { email } = await newAccount("fail");
    // Failing from the start, so nothing is kept on the device for it.
    await context.route(`${new URL(API).origin}${api}`, (route) => route.fulfill({ status: 503, contentType: "text/html", body: "<html>unavailable</html>" }));
    await signIn(page, email);
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".skeleton")).toHaveCount(0);
  });
}
