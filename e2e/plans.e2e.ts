import { expect, test } from "@playwright/test";
import { API, auth, newAccount, signIn } from "./helpers";

test("a plan shows as a whole-plan calendar and opens a week from it", async ({ page }) => {
  const { email, token } = await newAccount("plan");
  const res = await fetch(`${API}/plans`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ template_id: "plan-five-by-five" }),
  });
  const plan = await res.json();
  await signIn(page, email);
  await page.goto(`/plans/${plan.id}`);
  await page.getByRole("button", { name: "Whole plan" }).click();
  const calendar = page.getByRole("table", { name: "Plan calendar" });
  await expect(calendar).toBeVisible();
  // Twelve weeks of three sessions.
  await expect(calendar.getByRole("button", { name: /^Week \d+, \w+: Five by five/ })).toHaveCount(36);
  await page.screenshot({ path: "test-results/plan-calendar.png", fullPage: true });
  await calendar.getByRole("button", { name: "Open week 5" }).click();
  await expect(page.getByRole("tab", { name: /Week 5/ })).toHaveAttribute("aria-selected", "true");
});

test("renaming a repeating plan keeps it repeating", async ({ page }) => {
  const { email, token } = await newAccount("planname");
  const plan = await (await fetch(`${API}/plans`, { method: "POST", headers: auth(token), body: JSON.stringify({ plan: { name: "My week", weeks: [[]], repeat: true } }) })).json();
  expect(plan.repeat).toBe(true);
  await signIn(page, email);
  await page.goto(`/plans/${plan.id}`);
  await page.getByRole("button", { name: "Rename plan" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Name").fill("My training week");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "My training week" })).toBeVisible();
  const after = await (await fetch(`${API}/plans/${plan.id}`, { headers: auth(token) })).json();
  expect(after.name).toBe("My training week");
  expect(after.repeat).toBe(true);
});

test("a plan change that fails to save keeps the sheet open with what was typed", async ({ page, context }) => {
  const { email, token } = await newAccount("planfail");
  const plan = await (await fetch(`${API}/plans`, { method: "POST", headers: auth(token), body: JSON.stringify({ plan: { name: "My week", weeks: [[]], repeat: true } }) })).json();
  await signIn(page, email);
  await page.goto(`/plans/${plan.id}`);
  await expect(page.getByRole("heading", { name: "My week" })).toBeVisible();
  // Every save of the plan fails: no signal, or the server refusing it.
  await context.route(`${new URL(API).origin}/v1/plans/${plan.id}`, (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Try again shortly" }) }) : route.fallback(),
  );

  await page.getByRole("button", { name: "Add session" }).click();
  const session = page.getByRole("dialog");
  await session.getByLabel("What").fill("Long run");
  await session.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert").last()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(session.getByLabel("What")).toHaveValue("Long run");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Rename plan" }).click();
  const details = page.getByRole("dialog");
  await details.getByLabel("Name").fill("Base block");
  await details.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert").last()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(details.getByLabel("Name")).toHaveValue("Base block");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // A week that wasn't added isn't shown.
  await page.getByRole("button", { name: "Empty week" }).click();
  await expect(page.getByRole("alert").last()).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole("tab", { name: /Week 2/ })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: /Week 1/ })).toHaveAttribute("aria-selected", "true");
});
