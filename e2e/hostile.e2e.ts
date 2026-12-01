import { expect, test } from "@playwright/test";
import { API, logRun, newAccount, signIn } from "./helpers";

/** Screens under conditions a phone meets: a delete still unsynced. */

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
