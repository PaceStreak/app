import { expect, test, type Page } from "@playwright/test";
import { API, auth, newAccount, signIn } from "./helpers";

/**
 * A double tap on a Save that creates something makes one, not two. Each of these sent a POST per tap: the
 * button stayed enabled while the first request was on its way.
 */

async function count(token: string, path: string): Promise<number> {
  const res = await fetch(`${API}${path}`, { headers: auth(token) });
  expect(res.ok).toBe(true);
  const body = (await res.json()) as unknown[] | { chains: unknown[] };
  return (Array.isArray(body) ? body : body.chains).length;
}

/** Hold every API write for a moment, as a slow connection does, so a second tap lands before the first answer. */
async function slowWrites(page: Page) {
  await page.context().route(`${new URL(API).origin}/**`, async (route) => {
    if (route.request().method() !== "GET") await new Promise((r) => setTimeout(r, 800));
    await route.continue().catch(() => undefined);
  });
}

test("a double tap on Save adds one piece of gear", async ({ page }) => {
  const { email, token } = await newAccount("dtgear");
  await signIn(page, email);
  await page.goto("/settings/gear");
  await page.getByRole("button", { name: "Add gear" }).click();
  await page.getByLabel("Name").fill("Trail shoes");
  await slowWrites(page);
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).dblclick();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.waitForTimeout(1500);
  expect(await count(token, "/gear")).toBe(1);
});

test("a double tap on Save adds one gym", async ({ page }) => {
  const { email, token } = await newAccount("dtgym");
  await signIn(page, email);
  await page.goto("/settings/gyms");
  await page.getByRole("button", { name: "Add a gym" }).click();
  await page.getByLabel("Name").fill("Home");
  await slowWrites(page);
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).dblclick();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.waitForTimeout(1500);
  expect(await count(token, "/gyms")).toBe(1);
});

test("a double tap on Save adds one streak", async ({ page }) => {
  const { email, token } = await newAccount("dtchain");
  const before = await count(token, "/chains");
  await signIn(page, email);
  await page.goto("/settings/training");
  await page.getByRole("button", { name: "Add a streak" }).click();
  await slowWrites(page);
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).dblclick();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.waitForTimeout(1500);
  expect(await count(token, "/chains")).toBe(before + 1);
});

test("a double tap on a routine starting point copies it once", async ({ page }) => {
  const { email, token } = await newAccount("dtroutine");
  await signIn(page, email);
  await page.goto("/routines");
  const first = page.getByRole("button", { name: /exercises$/ }).first();
  await expect(first).toBeVisible();
  await slowWrites(page);
  await first.dblclick();
  await expect(page).toHaveURL(/\/routines\/[0-9a-f-]{36}$/);
  await page.waitForTimeout(1500);
  expect(await count(token, "/routines")).toBe(1);
});
