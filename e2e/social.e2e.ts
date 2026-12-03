import { expect, test } from "@playwright/test";
import { API, PASSWORD, newAccount, signIn } from "./helpers";

const auth = (token: string) => ({ "content-type": "application/json", authorization: `Bearer ${token}` });

test("a follower reacts to a session with a preset reaction", async ({ page }) => {
  const ana = await newAccount("ana");
  const ben = await newAccount("ben");
  // Followers-only (the default) would leave the follow waiting for approval.
  await fetch(`${API}/me/profile`, { method: "PATCH", headers: auth(ana.token), body: JSON.stringify({ visibility: "public" }) });
  const now = Date.now();
  await fetch(`${API}/workouts/${crypto.randomUUID()}`, {
    method: "PUT",
    headers: auth(ana.token),
    body: JSON.stringify({ discipline: "run", started_at: new Date(now - 3600_000).toISOString(), client_updated_at: new Date(now).toISOString(), duration_sec: 1800, distance_m: 5000 }),
  });
  expect((await fetch(`${API}/people/${ana.handle}/follow`, { method: "POST", headers: auth(ben.token) })).ok).toBe(true);

  await signIn(page, ben.email);
  await page.goto("/feed");
  await page.getByRole("button", { name: "Choose a reaction" }).first().click();
  await page.getByRole("button", { name: "On fire" }).click();
  await expect(page.getByRole("button", { name: /Remove your on fire/ })).toBeVisible();

  const feed = await (await fetch(`${API}/feed`, { headers: auth(ana.token) })).json();
  const reacted = feed.events.filter((e: { reactions?: Record<string, number> }) => Object.keys(e.reactions ?? {}).length);
  expect(reacted.map((e: { reactions: Record<string, number> }) => e.reactions)).toEqual([{ fire: 1 }]);
});

test("a buddy who is leaving stays listed, so the pair can be ended", async ({ page }) => {
  const ana = await newAccount("bana");
  const ben = await newAccount("bben");
  await fetch(`${API}/me/profile`, { method: "PATCH", headers: auth(ana.token), body: JSON.stringify({ visibility: "public" }) });
  expect((await fetch(`${API}/people/${ana.handle}/follow`, { method: "POST", headers: auth(ben.token) })).ok).toBe(true);
  expect((await fetch(`${API}/buddies`, { method: "POST", headers: auth(ben.token), body: JSON.stringify({ handle: ana.handle }) })).ok).toBe(true);
  const [pair] = await (await fetch(`${API}/buddies`, { headers: auth(ana.token) })).json();
  expect((await fetch(`${API}/buddies/${pair.id}/accept`, { method: "POST", headers: auth(ana.token) })).ok).toBe(true);
  // Ana asks for her account to be deleted: the pair stays, but nothing about how she's doing crosses over.
  expect((await fetch(`${API}/me/delete`, { method: "POST", headers: auth(ana.token), body: JSON.stringify({ password: PASSWORD }) })).ok).toBe(true);

  await signIn(page, ben.email);
  await page.goto("/buddies");
  const card = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: new RegExp(`@${ana.handle}`) }) });
  await expect(card).toBeVisible();
  await expect(page.getByText("Progress isn't shared right now")).toBeVisible();
  await page.getByRole("button", { name: "End", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End it" }).click();
  await expect(card).toHaveCount(0);
  const left = await (await fetch(`${API}/buddies`, { headers: auth(ben.token) })).json();
  expect(left).toEqual([]);
});

test("the feed reaches a friend's session behind a whole page of your own", async ({ page }) => {
  const ana = await newAccount("feedana");
  const ben = await newAccount("feedben");
  await fetch(`${API}/me/profile`, { method: "PATCH", headers: auth(ben.token), body: JSON.stringify({ visibility: "public" }) });
  expect((await fetch(`${API}/people/${ben.handle}/follow`, { method: "POST", headers: auth(ana.token) })).ok).toBe(true);
  const now = Date.now();
  const run = (i: number) => ({ discipline: "run", started_at: new Date(now - (i + 1) * 3_600_000).toISOString(), client_updated_at: new Date(now).toISOString(), duration_sec: 1800, distance_m: 5000 });
  await fetch(`${API}/workouts/${crypto.randomUUID()}`, { method: "PUT", headers: auth(ben.token), body: JSON.stringify(run(0)) });
  // Then more of Ana's own sessions than one page of the feed holds, all newer than Ben's.
  const ops = Array.from({ length: 26 }, (_, i) => ({ op: "put", id: crypto.randomUUID(), client_updated_at: new Date(now).toISOString(), workout: run(i) }));
  expect((await fetch(`${API}/workouts/batch`, { method: "POST", headers: auth(ana.token), body: JSON.stringify({ ops }) })).ok).toBe(true);

  await signIn(page, ana.email);
  await page.goto("/feed");
  await page.getByRole("button", { name: "Older" }).click();
  await expect(page.getByText(ben.handle).first()).toBeVisible();
});

test("a profile's grid uses the person's own week, so a kept week's rest days aren't gaps", async ({ page }) => {
  const { email, handle, token } = await newAccount("sunweek");
  // Weeks start on Sunday.
  expect((await fetch(`${API}/me/profile`, { method: "PATCH", headers: auth(token), body: JSON.stringify({ week_starts_on: 6, timezone: "UTC" }) })).ok).toBe(true);
  const today = new Date();
  today.setUTCHours(12, 0, 0, 0);
  const lastWeek = new Date(today.getTime() - ((today.getUTCDay() + 7) % 7) * 86_400_000 - 7 * 86_400_000); // last week's Sunday
  const ops = [0, 1, 2].map((d) => ({
    op: "put",
    id: crypto.randomUUID(),
    client_updated_at: new Date().toISOString(),
    workout: { discipline: "run", started_at: new Date(lastWeek.getTime() + d * 86_400_000).toISOString(), client_updated_at: new Date().toISOString(), duration_sec: 1800, distance_m: 5000 },
  }));
  expect((await fetch(`${API}/workouts/batch`, { method: "POST", headers: auth(token), body: JSON.stringify({ ops }) })).ok).toBe(true);

  await signIn(page, email);
  await page.goto(`/u/${handle}`);
  // Wednesday to Saturday of that kept week are rest, not missed days.
  await expect(page.locator('[title$="rest, week kept"]')).toHaveCount(4);
});

test("deleting a challenge that fails says so and stays on it", async ({ page, context }) => {
  const { email, token } = await newAccount("chdel");
  const today = new Date().toISOString().slice(0, 10);
  const ends = new Date(Date.now() + 13 * 86_400_000).toISOString().slice(0, 10);
  const res = await fetch(`${API}/challenges`, { method: "POST", headers: auth(token), body: JSON.stringify({ title: "Two weeks", kind: "active_days", target: 10, disciplines: [], starts_on: today, ends_on: ends, group_id: null }) });
  expect(res.ok).toBe(true);
  const c = await res.json();
  await signIn(page, email);
  await context.route(`${new URL(API).origin}/v1/challenges/${c.id}`, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Try again shortly" }) }) : route.fallback(),
  );
  await page.goto(`/challenges/${c.id}`);
  await page.getByRole("button", { name: "Options" }).click();
  await page.getByRole("button", { name: "Delete challenge" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Try again shortly" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/challenges/${c.id}$`));
});
