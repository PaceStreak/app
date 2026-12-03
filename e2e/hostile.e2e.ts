import { expect, test } from "@playwright/test";
import { API, auth, logRun, newAccount, signIn } from "./helpers";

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

for (const [kind, cut] of [
  ["an empty answer", () => ""],
  ["an answer cut short", (body: string) => body.slice(0, Math.floor(body.length / 2))],
] as const) {
  test(`${kind} from the API on a reload keeps the person signed in`, async ({ page, context }) => {
    const { email } = await newAccount("body");
    await signIn(page, email);
    await expect(page.getByRole("link", { name: "Today", exact: true }).last()).toBeVisible();
    // A 200 whose body didn't arrive whole: a proxy cut it off, or the connection dropped mid-answer.
    await context.route(`${new URL(API).origin}/v1/me`, async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: cut(await res.text()) });
    });
    await page.reload();
    await page.waitForTimeout(3000);
    await expect(page).not.toHaveURL(/\/login/);
    await expect(page.getByRole("link", { name: "Today", exact: true }).last()).toBeVisible();
  });
}

test("a streak milestone in the feed never reads 'undefined'", async ({ page }) => {
  const { email, token } = await newAccount("feedstreak");
  // A run every day for five weeks: past the 4-week streak milestone, which the API posts to the feed with
  // only the number of weeks (the streak's own name stays private).
  const now = Date.now();
  const ops = Array.from({ length: 35 }, (_, i) => ({
    op: "put",
    id: crypto.randomUUID(),
    client_updated_at: new Date(now).toISOString(),
    workout: { discipline: "run", started_at: new Date(now - (i + 1) * 86_400_000).toISOString(), client_updated_at: new Date(now).toISOString(), duration_sec: 1800, distance_m: 5000 },
  }));
  const res = await fetch(`${API}/workouts/batch`, { method: "POST", headers: auth(token), body: JSON.stringify({ ops }) });
  expect(res.ok).toBe(true);
  await signIn(page, email);
  await page.goto("/feed");
  await expect(page.getByText(/-week streak/).first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("undefined");
});

test("two measures saved offline for the same day both reach the server", async ({ page, context }) => {
  const { email, token } = await newAccount("bodyoff");
  await signIn(page, email);
  await page.goto("/body");
  const saveToday = page.getByRole("button", { name: "Save for today" });
  await page.getByLabel(/^Waist/).fill("80");
  // The day's measures are known (Save waits for them), then the signal goes.
  await expect(saveToday).toBeEnabled();
  await context.route(`${new URL(API).origin}/**`, (route) => route.abort("internetdisconnected"));
  await saveToday.click();
  await expect(page.getByRole("status").filter({ hasText: "Saved on this phone" })).toHaveCount(1);
  await page.getByLabel(/^Sleep/).fill("7.5");
  await saveToday.click();
  await expect(page.getByRole("status").filter({ hasText: "Saved on this phone" })).toHaveCount(2);

  await context.unroute(`${new URL(API).origin}/**`);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect
    .poll(async () => {
      const rows = await (await fetch(`${API}/body-metrics?days=7`, { headers: auth(token) })).json();
      return rows.map((r: { waist_cm: number | null; sleep_hours: number | null }) => [r.waist_cm, r.sleep_hours]);
    }, { timeout: 20_000 })
    .toEqual([[80, 7.5]]);
});

test("a measure saved on a cold start with no signal keeps the day's other measures", async ({ page, context }) => {
  const { email, token } = await newAccount("bodycold");
  const today = new Date().toISOString().slice(0, 10);
  const put = await fetch(`${API}/body-metrics/${today}`, { method: "PUT", headers: auth(token), body: JSON.stringify({ sleep_hours: 7.5 }) });
  expect(put.ok).toBe(true);
  // Signing in keeps the measures on the device; /body itself is never opened online.
  await signIn(page, email);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const req = indexedDB.open("pacestreak");
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        const kept = await new Promise<unknown>((resolve) => {
          const get = db.transaction("kv").objectStore("kv").get('q:["body"]');
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => resolve(undefined);
        });
        db.close();
        return Array.isArray(kept) ? kept.length : -1;
      }),
    )
    .toBe(1);
  await context.route(`${new URL(API).origin}/**`, (route) => route.abort("internetdisconnected"));
  // A full load: nothing is left in memory, as when the app is opened on a plane.
  await page.goto("/body");
  await page.getByLabel(/^Waist/).fill("80");
  await page.getByRole("button", { name: "Save for today" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved on this phone" })).toHaveCount(1);

  await context.unroute(`${new URL(API).origin}/**`);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect
    .poll(async () => {
      const rows = await (await fetch(`${API}/body-metrics?days=7`, { headers: auth(token) })).json();
      return rows.map((r: { waist_cm: number | null; sleep_hours: number | null }) => [r.waist_cm, r.sleep_hours]);
    }, { timeout: 20_000 })
    .toEqual([[80, 7.5]]);
});

test("a measure can't be saved before the day's other measures are known", async ({ page, context }) => {
  const { email } = await newAccount("bodyload");
  await context.route(`${new URL(API).origin}/v1/body-metrics?*`, (route) => route.fulfill({ status: 503, contentType: "text/html", body: "unavailable" }));
  await signIn(page, email);
  await page.goto("/body");
  await page.getByLabel(/^Waist/).fill("80");
  await expect(page.getByRole("button", { name: "Save for today" })).toBeDisabled();
  await expect(page.getByText("your earlier measures haven't loaded")).toBeVisible({ timeout: 20_000 });
});

test("the admin metrics and audit tabs say the API is failing instead of spinning or showing nothing", async ({ page, context }) => {
  const { email } = await newAccount("admfail");
  // An admin's session, with the admin API down.
  await context.route(`${new URL(API).origin}/v1/me`, async (route) => {
    const res = await route.fetch();
    const me = await res.json();
    await route.fulfill({ response: res, json: { ...me, user: { ...me.user, role: "admin" } } });
  });
  await context.route(`${new URL(API).origin}/v1/admin/**`, (route) => route.fulfill({ status: 503, contentType: "text/html", body: "<html>unavailable</html>" }));
  await signIn(page, email);
  await page.goto("/admin");
  await page.getByRole("button", { name: "Metrics" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Audit" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 20_000 });
});
