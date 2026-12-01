import { expect, test } from "@playwright/test";
import { API, newAccount, signIn } from "./helpers";

async function putRun(token: string, hoursAgo: number, tags: string[] = []) {
  const now = Date.now();
  const id = crypto.randomUUID();
  const res = await fetch(`${API}/workouts/${id}`, {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({
      discipline: "run",
      started_at: new Date(now - hoursAgo * 3600_000).toISOString(),
      client_updated_at: new Date(now).toISOString(),
      duration_sec: 1800,
      distance_m: 5000,
      tags,
    }),
  });
  expect(res.ok).toBe(true);
}

async function tagsOnServer(token: string) {
  const res = await fetch(`${API}/workouts/changes?since=0`, { headers: { authorization: `Bearer ${token}` } });
  return ((await res.json()).workouts as { tags?: string[]; deleted_at: string | null }[])
    .filter((w) => !w.deleted_at)
    .map((w) => (w.tags ?? []).join(","));
}

test("select sessions, tag them together, and undo", async ({ page }) => {
  const { email, token } = await newAccount("bulk");
  await putRun(token, 2);
  await putRun(token, 30);
  await signIn(page, email);
  await page.goto("/history");
  await page.getByRole("button", { name: "Select" }).click();
  for (const box of await page.getByRole("button", { name: /^Select Run/ }).all()) await box.click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.getByRole("button", { name: "Tag" }).click();
  await page.getByLabel("Tag").fill("Deload week");
  await page.getByRole("button", { name: "Add tag" }).click();
  await expect.poll(() => tagsOnServer(token)).toEqual(["deload-week", "deload-week"]);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => tagsOnServer(token)).toEqual(["", ""]);
});

test("a bulk tag is cut and counted as the server keeps it", async ({ page }) => {
  const { email, token } = await newAccount("bulkcap");
  const full = ["a", "b", "c", "d", "e", "f", "g", "h"];
  await putRun(token, 2, full);
  await putRun(token, 30);
  await signIn(page, email);
  await page.goto("/history");
  await page.getByRole("button", { name: "Select" }).click();
  for (const box of await page.getByRole("button", { name: /^Select Run/ }).all()) await box.click();
  await page.getByRole("button", { name: "Tag" }).click();
  await page.getByLabel("Tag").fill("Long run with the club 2026");
  await page.getByRole("button", { name: "Add tag" }).click();
  // The API keeps 24 characters and 8 tags: the session that has 8 was left as it was.
  await expect(page.getByText("#long-run-with-the-club-2 added to 1 session", { exact: true })).toBeVisible();
  await expect(page.getByText("1 already has 8 tags, so it was left as it was.")).toBeVisible();
  await expect.poll(async () => (await tagsOnServer(token)).sort()).toEqual([full.join(","), "long-run-with-the-club-2"]);
});
