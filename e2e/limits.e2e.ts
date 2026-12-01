import { expect, test, type Page } from "@playwright/test";
import { API, auth, newAccount, serverWorkouts, signIn } from "./helpers";

/**
 * The forms refuse what the API would refuse (api/src/modules/training/schemas.ts), with the reason next to
 * the field, in the person's units. Before, the session was saved on the device, sent, refused, and parked
 * as unsynced; or the value was silently dropped.
 */

async function openRun(page: Page) {
  await page.getByRole("button", { name: /log a session/i }).first().click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
}

/** Nothing reached the server, after giving a push time to happen. */
async function nothingSent(page: Page, token: string) {
  await page.waitForTimeout(1500);
  expect(await serverWorkouts(token)).toEqual([]);
}

test("the log sheet says a distance is over the limit, in miles, and saves nothing", async ({ page }) => {
  const { email, token } = await newAccount("limmi");
  const res = await fetch(`${API}/me/profile`, { method: "PATCH", headers: auth(token), body: JSON.stringify({ distance_unit: "mi" }) });
  expect(res.ok).toBe(true);
  await signIn(page, email);
  await openRun(page);
  await page.getByRole("button", { name: "30 min" }).click();
  await page.getByPlaceholder("0", { exact: true }).fill("700");
  await page.getByRole("button", { name: "Save run" }).click();
  await expect(page.getByText("Distance can be up to 621.3 mi.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save run" })).toBeVisible();
  await nothingSent(page, token);

  await page.getByPlaceholder("0", { exact: true }).fill("7");
  await expect(page.getByText("Distance can be up to 621.3 mi.")).toBeHidden();
  await page.getByRole("button", { name: "Save run" }).click();
  await expect.poll(async () => (await serverWorkouts(token)).length, { timeout: 20_000 }).toBe(1);
});

test("the log sheet refuses a 49-hour session, a heart rate of 300 and 25 km of climbing", async ({ page }) => {
  const { email, token } = await newAccount("limrun");
  await signIn(page, email);
  await openRun(page);
  await page.getByLabel("Custom duration, minutes or h:mm").fill("49:00");
  await page.getByRole("button", { name: /title, tags, heart rate, elevation/i }).click();
  await page.getByLabel("Average heart rate in beats per minute").fill("300");
  await page.getByLabel("Elevation gain in metres").fill("25000");
  await page.getByRole("button", { name: "Save run" }).click();
  await expect(page.getByText("A session can be up to 48 hours.")).toBeVisible();
  await expect(page.getByText("Heart rate is between 30 and 240 bpm.")).toBeVisible();
  await expect(page.getByText("Elevation gain can be up to 20,000 m.")).toBeVisible();
  await nothingSent(page, token);
});

test("quick edit refuses an out-of-range distance and an unreadable duration instead of dropping them", async ({ page }) => {
  const { email, token } = await newAccount("limqe");
  const id = crypto.randomUUID();
  const put = await fetch(`${API}/workouts/${id}`, {
    method: "PUT",
    headers: auth(token),
    body: JSON.stringify({ discipline: "run", started_at: new Date(Date.now() - 3_600_000).toISOString(), duration_sec: 1800, distance_m: 5000, client_updated_at: new Date().toISOString() }),
  });
  expect(put.ok).toBe(true);
  await signIn(page, email);
  await page.goto(`/workouts/${id}/edit`);
  await page.getByLabel("Distance (km)").fill("2000");
  await page.getByLabel("Duration (h:mm)").fill("half an hour");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Distance can be up to 1,000 km.")).toBeVisible();
  await expect(page.getByText("Type a length like 45 or 1:15.")).toBeVisible();
  await expect(page).toHaveURL(/\/edit$/);
  await page.waitForTimeout(1500);
  const [w] = await serverWorkouts(token);
  expect(w.distance_m).toBe(5000);
});

test("a strength session with a set over the API's limits can't be saved", async ({ page }) => {
  const { email, token } = await newAccount("limset");
  await signIn(page, email);
  await page.goto("/workouts/live");
  await page.getByRole("button", { name: /add exercise/i }).click();
  await page.locator("input[type=search], input[placeholder*=earch]").first().fill("back squat");
  await page.locator("button:visible", { hasText: "Back squat" }).first().click();
  await page.getByLabel("Set 1 weight in kg").fill("3000");
  await page.getByLabel("Set 1 reps").fill("5");
  await page.getByRole("button", { name: "Complete set 1" }).click();
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("button", { name: "Save workout" }).click();
  await expect(page.getByText("Back squat, set 1: weight can be up to 2,000 kg.")).toBeVisible();
  await expect(page).toHaveURL(/\/workouts\/live/);
  await nothingSent(page, token);
});
