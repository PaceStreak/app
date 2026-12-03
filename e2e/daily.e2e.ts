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

test("text shared into today's journal is added to the day, keeping its mood and note", async ({ page }) => {
  const { email, token } = await newAccount("share");
  const put = await fetch(`${API}/journal/${todayIso()}`, { method: "PUT", headers: auth(token), body: JSON.stringify({ mood: 4, note: "Slept well." }) });
  expect(put.ok).toBe(true);

  await signIn(page, email);
  // What the service worker's share target leaves behind.
  await page.evaluate(async () => {
    const cache = await caches.open("pacestreak-share");
    await cache.put("/share-target/text", new Response("https://example.com/a-good-read"));
  });
  await page.goto("/share");
  await page.getByRole("button", { name: "Add to today's journal" }).click();
  await expect(page).toHaveURL(/\/journal/);

  const entry = (await (await fetch(`${API}/journal?days=1`, { headers: auth(token) })).json())[0];
  expect(entry).toMatchObject({ mood: 4, note: "Slept well.\n\nhttps://example.com/a-good-read" });
});
