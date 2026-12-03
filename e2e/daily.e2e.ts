import { expect, test } from "@playwright/test";
import { API, auth, newAccount, signIn } from "./helpers";

const todayIso = () => new Date().toISOString().slice(0, 10);

test("a note added from the board's 'crossed off' toast keeps the day crossed off", async ({ page }) => {
  const { email, token } = await newAccount("note");
  const habit = await (await fetch(`${API}/habits`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Read" }) })).json();

  await signIn(page, email);
  await page.goto("/");
  await page.locator(`[data-today="true"][aria-label^="Read, "]`).click();
  await page.getByRole("button", { name: "Add a note" }).click();
  await page.getByLabel("Note").fill("Two chapters");
  await page.getByRole("button", { name: "Save" }).click();

  await expect.poll(async () => {
    const h = await (await fetch(`${API}/habits/${habit.id}`, { headers: auth(token) })).json();
    return h.days?.find((d: { date: string }) => d.date === todayIso()) ?? null;
  }).toMatchObject({ amount: 1, note: "Two chapters" });
});
