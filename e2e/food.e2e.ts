import { expect, test } from "@playwright/test";
import { API, auth, newAccount, signIn } from "./helpers";

test("log foods to meals and see the day's totals add up and survive a reload", async ({ page }) => {
  const { email, token } = await newAccount("food");
  await signIn(page, email);
  await page.goto("/food");
  const total = (label: string) => page.locator(".card", { has: page.getByText(label, { exact: true }) }).locator("p.num");

  const add = async (meal: string, name: string, servings: string, kcal: string, protein: string, save = false) => {
    await page.locator("section", { has: page.getByRole("heading", { name: new RegExp(`^${meal}`) }) }).getByRole("button", { name: "Add", exact: true }).click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Add food" });
    await sheet.getByLabel("Name").fill(name);
    await sheet.getByLabel("Servings").fill(servings);
    await sheet.getByLabel("Calories per serving").fill(kcal);
    await sheet.getByLabel("Protein per serving").fill(protein);
    await sheet.getByRole("button", { name: save ? "Log and save food" : "Log it" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Logged" }).last()).toBeVisible();
  };
  await add("Breakfast", "Porridge", "1", "350", "12", true);
  await add("Lunch", "Chicken wrap", "2", "400", "30");

  await expect(total("Calories")).toHaveText(/^1150/);
  await expect(total("Protein")).toHaveText(/^72/);
  await expect(page.getByRole("heading", { name: "Lunch · 800 kcal" })).toBeVisible();
  await page.reload();
  await expect(total("Calories")).toHaveText(/^1150/);
  await expect(page.getByText("Chicken wrap")).toBeVisible();

  const today = new Date().toISOString().slice(0, 10);
  const day = await (await fetch(`${API}/nutrition/days/${today}`, { headers: auth(token) })).json();
  expect(day.totals.kcal).toBe(1150);
  expect(day.entries.map((e: { meal: string; name: string }) => `${e.meal}:${e.name}`).sort()).toEqual(["breakfast:Porridge", "lunch:Chicken wrap"]);

  // Removing one comes off the totals, with Undo.
  await page.getByRole("button", { name: "Remove Porridge" }).click();
  await expect(total("Calories")).toHaveText(/^800/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(total("Calories")).toHaveText(/^1150/);
});

test("a recipe that used a deleted food can still be edited, and says the food is left out", async ({ page }) => {
  const { email, token } = await newAccount("recgone");
  const food = async (name: string, kcal: number) =>
    (await (await fetch(`${API}/nutrition/foods`, { method: "POST", headers: auth(token), body: JSON.stringify({ name, kcal, protein_g: 5, carbs_g: 20, fat_g: 3 }) })).json()) as { id: string };
  const oats = await food("Oats", 150);
  const milk = await food("Milk", 100);
  const recipe = await (
    await fetch(`${API}/nutrition/recipes`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Porridge", serves: 1, items: [{ food_id: oats.id, servings: 1 }, { food_id: milk.id, servings: 1 }] }) })
  ).json();
  expect((await fetch(`${API}/nutrition/foods/${oats.id}`, { method: "DELETE", headers: auth(token) })).ok).toBe(true);

  await signIn(page, email);
  await page.goto("/food");
  await page.getByRole("button", { name: /^Porridge/ }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Edit recipe" });
  await expect(sheet.getByText("No longer a saved food, so saving leaves it out: Oats")).toBeVisible();
  await expect(sheet.getByText("100 kcal a serving")).toBeVisible();
  await sheet.getByLabel("Serves").fill("2");
  await sheet.getByRole("button", { name: "Save recipe" }).click();
  await expect(sheet).toHaveCount(0);
  const saved = (await (await fetch(`${API}/nutrition/recipes`, { headers: auth(token) })).json()).find((r: { id: string }) => r.id === recipe.id);
  expect(saved.serves).toBe(2);
  expect(saved.items.map((i: { name: string }) => i.name)).toEqual(["Milk"]);
});

test("'Log and save' that fails on the log keeps the saved food, and a retry doesn't save it twice", async ({ page }) => {
  const { email, token } = await newAccount("logsave");
  await signIn(page, email);
  await page.goto("/food");
  await page.locator("section", { has: page.getByRole("heading", { name: /^Breakfast/ }) }).getByRole("button", { name: "Add", exact: true }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Add food" });
  await sheet.getByLabel("Name").fill("Granola");
  // More servings than the API takes: the food saves, the entry is refused.
  await sheet.getByLabel("Servings").fill("60");
  await sheet.getByLabel("Calories per serving").fill("200");
  await sheet.getByRole("button", { name: "Log and save food" }).click();
  await expect(page.getByRole("alert").last()).toBeVisible();
  await sheet.getByLabel("Servings").fill("1");
  // The second button: "Log and save food" again if it is still offered.
  await sheet.getByRole("button", { name: /^Log/ }).last().click();
  await expect(page.getByRole("status").filter({ hasText: "Logged" }).last()).toBeVisible();
  const foods = await (await fetch(`${API}/nutrition/foods`, { headers: auth(token) })).json();
  expect(foods.map((f: { name: string }) => f.name)).toEqual(["Granola"]);
});
