import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { API, PASSWORD, auth, newAccount, signIn } from "./helpers";

test("profile edits persist, and an export downloads everything", async ({ page }) => {
  const { email, handle, token } = await newAccount("prof");
  await fetch(`${API}/habits`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Floss" }) });
  await signIn(page, email);
  await page.goto("/settings/profile");
  await page.getByLabel("Name").fill("Grace Hopper");
  await page.getByLabel("Bio").fill("Compilers by day, intervals by night.");
  await page.getByRole("radio", { name: "Colour 4" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();

  await page.reload();
  await expect(page.getByLabel("Name")).toHaveValue("Grace Hopper");
  await expect(page.getByLabel("Bio")).toHaveValue("Compilers by day, intervals by night.");
  await expect(page.getByRole("radio", { name: "Colour 4" })).toHaveAttribute("aria-checked", "true");
  const me = await (await fetch(`${API}/me`, { headers: auth(token) })).json();
  expect([me.profile.display_name, me.profile.bio, me.profile.avatar_hue]).toEqual(["Grace Hopper", "Compilers by day, intervals by night.", 90]);

  await page.goto("/settings/data");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /Everything \(JSON\)/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.json$/);
  const data = JSON.parse(readFileSync((await file.path())!, "utf8"));
  const text = JSON.stringify(data);
  expect(text).toContain(handle);
  expect(text).toContain("Floss");
  expect(text).toContain("Grace Hopper");
  // Busy state clears once the file is ready.
  await expect(page.getByText("Preparing…")).toHaveCount(0);

  const csv = page.waitForEvent("download");
  await page.getByRole("button", { name: /Spreadsheet \(CSV\)/ }).click();
  expect((await csv).suggestedFilename()).toMatch(/\.zip$/);
});

test("deleting the account signs out; signing back in offers to keep it", async ({ page }) => {
  const { email, token } = await newAccount("del");
  await signIn(page, email);
  await page.goto("/settings/data");
  await page.getByRole("button", { name: "Delete my account" }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Delete your account" });
  await sheet.getByRole("textbox", { name: "Password" }).fill("not-the-password-at-all");
  await sheet.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete my account" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /password/i })).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/data/);

  await sheet.getByRole("textbox", { name: "Password" }).fill(PASSWORD);
  await sheet.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/\/login/);
  // Every session went with it.
  expect((await fetch(`${API}/me`, { headers: auth(token) })).status).toBe(401);

  await signIn(page, email);
  await expect(page.getByText("Your account is set to be deleted")).toBeVisible();
  await page.getByRole("button", { name: "Keep my account" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your account is staying" })).toBeVisible();
  await expect(page.getByText("Your account is set to be deleted")).toHaveCount(0);
});

test("quick taps on planned days and quiet days all count", async ({ page, context }) => {
  const { email, token } = await newAccount("days");
  await signIn(page, email);
  // A slow connection: each profile save takes a while to come back.
  await context.route(`${new URL(API).origin}/v1/me/profile`, async (route) => {
    if (route.request().method() === "PATCH") await new Promise((r) => setTimeout(r, 800));
    await route.fallback();
  });
  const profile = async () => (await (await fetch(`${API}/me`, { headers: auth(token) })).json()).profile;

  await page.goto("/settings/training");
  for (const day of ["Mo", "We", "Fr"]) await page.getByRole("button", { name: day, exact: true }).click();
  for (const day of ["Mo", "We", "Fr"]) await expect(page.getByRole("button", { name: day, exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await profile()).training_days, { timeout: 15_000 }).toBe(0b10101);
  await page.waitForTimeout(1_000);
  for (const day of ["Mo", "We", "Fr"]) await expect(page.getByRole("button", { name: day, exact: true })).toHaveAttribute("aria-pressed", "true");

  await page.goto("/settings/notifications");
  const quiet = page.getByRole("group", { name: "Quiet days" });
  for (const day of ["Saturday", "Sunday"]) await quiet.getByRole("button", { name: day, exact: true }).click();
  await expect.poll(async () => (await profile()).quiet_days, { timeout: 15_000 }).toBe(0b1100000);
  await page.waitForTimeout(1_000);
  for (const day of ["Saturday", "Sunday"]) await expect(quiet.getByRole("button", { name: day, exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("turning off two notification switches quickly keeps both off", async ({ page, context }) => {
  const { email, token } = await newAccount("chans");
  await signIn(page, email);
  // The server merges each change with a read and then a write, so two PUTs handled at once could still lose one:
  // the app sends them one after another.
  let inFlight = 0;
  let most = 0;
  await context.route(`${new URL(API).origin}/v1/notifications/preferences`, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    most = Math.max(most, ++inFlight);
    await new Promise((r) => setTimeout(r, 800));
    const res = await route.fetch();
    inFlight -= 1;
    await route.fulfill({ response: res });
  });
  await page.goto("/settings/notifications");
  await page.getByRole("switch", { name: "Follows, kudos and comments push" }).click();
  await page.getByRole("switch", { name: "Groups and challenges push" }).click();
  const pushOf = async () => {
    const prefs = await (await fetch(`${API}/notifications/preferences`, { headers: auth(token) })).json();
    return Object.fromEntries(prefs.categories.filter((c: { id: string }) => ["social", "groups"].includes(c.id)).map((c: { id: string; push: boolean }) => [c.id, c.push]));
  };
  await expect.poll(pushOf).toEqual({ social: false, groups: false });
  await page.waitForTimeout(1_000);
  expect(await pushOf()).toEqual({ social: false, groups: false });
  expect(most).toBe(1);
});

test("after a failed import the same backup can be picked again", async ({ page, context }) => {
  const { email } = await newAccount("reimport");
  await signIn(page, email);
  await context.route(`${new URL(API).origin}/v1/me/import`, (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Try again shortly" }) }));
  await page.goto("/settings/data");
  const input = page.locator('input[type="file"][accept="application/json,.json"]');
  await input.setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ workouts: [] })) });
  await expect(page.getByRole("alert").last()).toBeVisible();
  // Browsers fire no change for the file the input already holds, so a retry with it would do nothing.
  await expect(input).toHaveValue("");
});

test("the Security row's switches can't be turned off, and say why", async ({ page }) => {
  const { email } = await newAccount("locked");
  await signIn(page, email);
  await page.goto("/settings/notifications");
  await expect(page.getByRole("switch", { name: "Security push" })).toBeDisabled();
  await expect(page.getByText("Always on, so you hear about anyone else touching your account.")).toBeVisible();
});

test("a failed unblock says so", async ({ page, context }) => {
  const ana = await newAccount("unbl");
  const ben = await newAccount("unblb");
  expect((await fetch(`${API}/people/${ben.handle}/block`, { method: "POST", headers: auth(ana.token) })).ok).toBe(true);
  await signIn(page, ana.email);
  await context.route(`${new URL(API).origin}/v1/people/*/block`, (route) =>
    route.request().method() === "DELETE" ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Try again shortly" }) }) : route.fallback(),
  );
  await page.goto("/settings/privacy");
  await page.getByRole("button", { name: "Unblock" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Try again shortly" })).toBeVisible();
});

test("a handle check that fails doesn't leave the last answer up", async ({ page, context }) => {
  const ana = await newAccount("hchk");
  const ben = await newAccount("hchkb");
  await signIn(page, ana.email);
  await context.route(`${new URL(API).origin}/v1/handles/*`, (route) =>
    route.request().url().endsWith(`/${ben.handle}`) ? route.fallback() : route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Try again shortly" }) }),
  );
  await page.goto("/settings/profile");
  const handle = page.getByLabel("Handle");
  await handle.fill(ben.handle);
  await expect(page.getByText("Taken", { exact: true })).toBeVisible();
  await handle.fill(`${ana.handle.slice(0, 20)}x`);
  await page.waitForTimeout(1_000);
  await expect(page.getByText("Taken", { exact: true })).toHaveCount(0);
});
