import { expect, test, type Page } from "@playwright/test";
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

/** A session as this device's store holds it, or null. */
function storedWorkout(page: Page, id: string) {
  return page.evaluate((wid) => new Promise<{ tags: string[] } | null>((resolve, reject) => {
    const req = indexedDB.open("pacestreak");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const get = req.result.transaction("workouts").objectStore("workouts").get(wid);
      get.onsuccess = () => {
        resolve(get.result ?? null);
        req.result.close();
      };
    };
  }), id);
}

test("an edit left without saving doesn't come back over a newer change to the session", async ({ page }) => {
  const { email, token } = await newAccount("edit");
  const id = crypto.randomUUID();
  const workout = (tags: string[], at: string) => ({
    discipline: "strength", title: "Push day", started_at: new Date(Date.now() - 3_600_000).toISOString(), duration_sec: 2400, tags, client_updated_at: at,
    sets: [{ exercise_id: "back-squat", position: 0, set_index: 0, weight_kg: 100, reps: 5 }],
  });
  const batch = (tags: string[]) => {
    const at = new Date().toISOString();
    return fetch(`${API}/workouts/batch`, { method: "POST", headers: auth(token), body: JSON.stringify({ ops: [{ op: "put", id, client_updated_at: at, workout: workout(tags, at) }] }) });
  };
  expect((await batch([])).ok).toBe(true);

  await signIn(page, email);
  await page.goto("/history");
  await expect(page.getByText("Push day").first()).toBeVisible({ timeout: 20_000 });
  // Open Edit and leave with Back: the draft is already on the device.
  await page.goto(`/workouts/${id}/edit`);
  await expect(page.getByText("Editing")).toBeVisible();
  await page.waitForTimeout(600);
  await page.goBack();

  // Meanwhile the session is tagged elsewhere, and this device pulls it.
  expect((await batch(["deload"])).ok).toBe(true);
  await page.reload();
  await expect.poll(async () => (await storedWorkout(page, id))?.tags, { timeout: 20_000 }).toEqual(["deload"]);

  await page.goto(`/workouts/${id}/edit`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/workouts/${id}$`));
  await expect.poll(async () => {
    const res = await fetch(`${API}/workouts/changes?since=0`, { headers: auth(token) });
    const w = (await res.json()).workouts.find((x: { id: string }) => x.id === id);
    return { tags: w.tags, newer: w.client_updated_at > new Date(Date.now() - 10_000).toISOString() };
  }, { timeout: 20_000 }).toEqual({ tags: ["deload"], newer: true });
});

const dayAmount = async (token: string, habitId: string) => {
  const h = await (await fetch(`${API}/habits/${habitId}`, { headers: auth(token) })).json();
  return h.days?.find((d: { date: string }) => d.date === todayIso())?.amount ?? 0;
};

test("a focus timer's Stop whose answer is lost doesn't add the minutes twice", async ({ page }) => {
  const { email, token } = await newAccount("focus");
  const habit = await (await fetch(`${API}/habits`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Study", kind: "duration", daily_goal: 60 }) })).json();

  await signIn(page, email);
  await page.clock.install();
  await page.goto(`/habits/${habit.id}`);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.clock.fastForward("25:00");

  // The first Stop reaches the server, and its answer is lost on the way back.
  let lost = false;
  await page.route(/\/v1\/habits\/[^/]+\/days\//, async (route) => {
    if (lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.abort("connectionreset");
  });
  const stop = page.getByRole("button", { name: "Stop and add the minutes" });
  await stop.click();
  await expect.poll(() => lost).toBe(true);
  await page.waitForTimeout(1000);
  // Pressed again if it's still there, as anyone would.
  if ((await stop.isVisible()) && (await stop.isEnabled())) await stop.click();
  await page.waitForTimeout(2000);
  expect(await dayAmount(token, habit.id)).toBe(25);
});

test("a rest timer given 15 more seconds after it went off goes off again and closes", async ({ page }) => {
  const { email } = await newAccount("rest");
  await signIn(page, email);
  await page.clock.install();
  await page.goto("/tools");
  const minute = page.getByRole("button", { name: "1:00", exact: true });
  await expect(minute).toBeVisible();
  await page.clock.pauseAt(new Date(Date.now() + 5_000));
  await minute.click();
  const bar = page.getByRole("timer", { name: "Rest timer" });
  await expect(bar).toBeVisible();
  await page.clock.runFor(61_000);
  await expect(bar.getByText("Rest's up")).toBeVisible();
  await bar.getByRole("button", { name: "15 seconds more" }).click();
  await expect(bar.getByText("Rest", { exact: true })).toBeVisible();
  await page.clock.runFor(16_000);
  await expect(bar.getByText("Rest's up")).toBeVisible();
  await page.clock.runFor(3_000);
  await expect(bar).toBeHidden();
});

/** A strength session with one set, put straight into the API. */
async function putWorkout(token: string, id: string, title = "Push day") {
  const at = new Date().toISOString();
  const workout = {
    discipline: "strength", title, started_at: new Date(Date.now() - 3_600_000).toISOString(), duration_sec: 2400, tags: [], client_updated_at: at,
    sets: [{ exercise_id: "back-squat", position: 0, set_index: 0, weight_kg: 100, reps: 5 }],
  };
  const res = await fetch(`${API}/workouts/batch`, { method: "POST", headers: auth(token), body: JSON.stringify({ ops: [{ op: "put", id, client_updated_at: at, workout }] }) });
  expect(res.ok).toBe(true);
}

test("a readiness check-in the server refuses says so", async ({ page }) => {
  const { email, token } = await newAccount("ready");
  await putWorkout(token, crypto.randomUUID());
  await signIn(page, email);
  await page.route(/\/v1\/readiness\/\d{4}-\d{2}-\d{2}$/, (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "Readiness is down" }) }) : route.continue(),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Check in" }).click();
  for (const label of ["Sleep", "Energy", "Soreness"]) await page.getByRole("button", { name: `${label} 3 of 5` }).click();
  await page.getByRole("region", { name: "Morning check-in" }).getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Readiness is down")).toBeVisible();
});

test("a session restored from the trash is back in Sessions at once", async ({ page }) => {
  const { email, token } = await newAccount("trash");
  const id = crypto.randomUUID();
  await putWorkout(token, id, "Leg day");
  await signIn(page, email);
  await page.goto("/history");
  await expect(page.getByText("Leg day").first()).toBeVisible({ timeout: 20_000 });

  // Deleted on another device; this one pulls the deletion.
  const at = new Date().toISOString();
  const del = await fetch(`${API}/workouts/batch`, { method: "POST", headers: auth(token), body: JSON.stringify({ ops: [{ op: "delete", id, client_updated_at: at }] }) });
  expect(del.ok).toBe(true);
  await page.goto("/trash");
  // The sync on start has taken it off this device.
  await expect.poll(() => storedWorkout(page, id), { timeout: 20_000 }).toBe(null);
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByText(/^Leg day, .* restored$/)).toBeVisible();
  // Within the app, not a reload (which pulls on start).
  await page.evaluate(() => {
    history.pushState({}, "", "/history");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page).toHaveURL(/\/history$/);
  // In the list, not the "restored" toast.
  await expect(page.getByRole("main").getByText("Leg day").first()).toBeVisible({ timeout: 10_000 });
});

test("the journal reaches last year's days in early January", async ({ page }) => {
  const { email } = await newAccount("jan");
  await signIn(page, email);
  await page.clock.install({ time: new Date("2027-01-02T12:00:00Z") });
  await page.goto("/journal");
  await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
  await page.getByRole("button", { name: "Previous day" }).click();
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(page.getByRole("heading", { name: /^(Dec 31|31 Dec)$/ })).toBeVisible();
  await page.getByLabel("A line or two about the day").fill("New Year's Eve run");
  const sent = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/journal/2026-12-31"));
  await page.getByRole("button", { name: "Save note" }).click();
  await sent;
});

test("marking picked days done keeps a day that went past the goal", async ({ page }) => {
  const { email, token } = await newAccount("bulk");
  const habit = await (await fetch(`${API}/habits`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Water", kind: "count", daily_goal: 8 }) })).json();
  const put = await fetch(`${API}/habits/${habit.id}/days/${todayIso()}`, { method: "PUT", headers: auth(token), body: JSON.stringify({ amount: 10 }) });
  expect(put.ok).toBe(true);

  await signIn(page, email);
  await page.goto(`/habits/${habit.id}`);
  await page.getByRole("button", { name: "Select days" }).click();
  await page.locator('[role="grid"] button.ring-accent').click();
  await page.getByRole("button", { name: "Mark 1 done" }).click();
  await expect(page.getByText("1 day marked done")).toBeVisible();
  expect(await dayAmount(token, habit.id)).toBe(10);
});

test("Adjust today opens on its main choices after an 'under the weather' option was used", async ({ page }) => {
  const { email, token } = await newAccount("adjust");
  await putWorkout(token, crypto.randomUUID());
  const low = await fetch(`${API}/readiness/${todayIso()}`, { method: "PUT", headers: auth(token), body: JSON.stringify({ sleep: 1, energy: 1, soreness: 5 }) });
  expect(low.ok).toBe(true);

  await signIn(page, email);
  await page.goto("/");
  await page.getByRole("region", { name: "How you're feeling today" }).getByRole("button", { name: "Adjust today" }).click();
  await page.getByRole("button", { name: /^Under the weather/ }).click();
  await page.getByRole("button", { name: /^Rest today/ }).click();
  await expect(page.getByText("Rest day logged")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();

  await page.getByRole("region", { name: "How you're feeling today" }).getByRole("button", { name: "Adjust today" }).click();
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Adjust today" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^A lighter version/ })).toBeVisible();
});

test("a malformed week on the recap falls back to last week", async ({ page }) => {
  const { email } = await newAccount("recap");
  await signIn(page, email);
  await page.goto("/recap?week=2026-1");
  await expect(page.getByRole("heading", { name: "Last week" })).toBeVisible();
});

test("a focus timer's Stop refused after the write doesn't add the minutes again on the next press", async ({ page }) => {
  const { email, token } = await newAccount("focus5xx");
  const habit = await (await fetch(`${API}/habits`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Study", kind: "duration", daily_goal: 60 }) })).json();

  await signIn(page, email);
  await page.clock.install();
  await page.goto(`/habits/${habit.id}`);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.clock.fastForward("25:00");

  // The first Stop is written, then answered with a 500 (a Worker that fails
  // after its batch commits).
  let refused = false;
  await page.route(/\/v1\/habits\/[^/]+\/days\//, async (route) => {
    if (refused) return route.continue();
    refused = true;
    await route.fetch();
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: "Internal Server Error" }) });
  });
  const refetched = page.waitForResponse((r) => r.request().method() === "GET" && new RegExp(`/v1/habits/${habit.id}(\\?|$)`).test(r.url()));
  const stop = page.getByRole("button", { name: "Stop and add the minutes" });
  await stop.click();
  await expect.poll(() => refused).toBe(true);
  // The rollback refetches the habit, which now holds the 25 minutes.
  await refetched;
  await expect(stop).toBeEnabled();
  await stop.click();
  await expect(stop).toBeHidden();
  expect(await dayAmount(token, habit.id)).toBe(25);
});
