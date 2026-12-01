import { expect, test, type Page } from "@playwright/test";
import { API, auth, logRun, newAccount, serverWorkouts, signIn } from "./helpers";

/** A run on the server, as another device would have logged it. */
async function serverRun(token: string, km: number) {
  const id = crypto.randomUUID();
  const res = await fetch(`${API}/workouts/${id}`, {
    method: "PUT",
    headers: auth(token),
    body: JSON.stringify({ discipline: "run", started_at: new Date(Date.now() - 3_600_000).toISOString(), duration_sec: 1800, distance_m: km * 1000, client_updated_at: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`put workout: ${res.status} ${await res.text()}`);
  return id;
}

/** A browser that won't open IndexedDB at all: storage turned off, some private modes. */
async function noIndexedDB(page: Page) {
  await page.addInitScript(() => {
    const denied = () => {
      throw new DOMException("The user denied permission to access the database.", "SecurityError");
    };
    Object.defineProperty(window, "indexedDB", { configurable: true, get: () => ({ open: denied, deleteDatabase: denied, databases: async () => [] }) });
  });
}

test("with no on-device storage the screens show the server's sessions instead of loading forever", async ({ page }) => {
  const { email, token } = await newAccount("nodb");
  const id = await serverRun(token, 6);
  await noIndexedDB(page);
  await signIn(page, email);

  await expect(page.getByRole("heading", { name: "Recent sessions" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Run 6\.00 km/ })).toBeVisible();

  await page.goto("/history");
  await expect(page.getByRole("link", { name: /^Run 6\.00 km/ })).toBeVisible();

  await page.goto(`/workouts/${id}`);
  await expect(page.getByText("6.00", { exact: false }).first()).toBeVisible();
  await expect(page.locator(".skeleton")).toHaveCount(0);
});

test("with no on-device storage a save says it failed instead of sticking", async ({ page }) => {
  const { email } = await newAccount("nodbsave");
  await noIndexedDB(page);
  await signIn(page, email);
  await page.getByRole("button", { name: /log a session/i }).first().click();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await page.getByRole("button", { name: "30 min" }).click();
  const save = page.getByRole("button", { name: "Save run" });
  await save.click();
  await expect(page.getByText(/couldn't save this session/i)).toBeVisible();
  await expect(save).toBeEnabled();
});

test("a sheet that unmounts on close gives focus back to what opened it", async ({ page }) => {
  const { email, token } = await newAccount("focus");
  const res = await fetch(`${API}/habits`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "Water", kind: "count", daily_goal: 6, unit: "glasses" }) });
  expect(res.ok).toBe(true);
  await signIn(page, email);

  const cell = page.locator('button.board-day[data-today="true"]');
  await expect(cell).toBeVisible();
  const dialog = page.getByRole("dialog");

  // Escape.
  await cell.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(cell).toBeFocused();

  // The close button.
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(cell).toBeFocused();

  // A sheet that stays mounted, and the confirm sheet, do the same (the
  // browser restores focus itself there; kept as a guard).
  await page.getByRole("link", { name: /^Water/ }).first().click();
  const edit = page.getByRole("button", { name: "Edit habit" });
  await edit.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();

  const remove = page.getByRole("button", { name: "Delete", exact: true });
  await remove.focus();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(remove).toBeFocused();
});

test("a session with a value out of the API's range doesn't hold back the ones after it", async ({ page }) => {
  const { email, token } = await newAccount("range");
  await signIn(page, email);
  await logRun(page, "2000"); // 2,000 km: over the API's 1,000 km
  await logRun(page, "5");
  await expect.poll(async () => (await serverWorkouts(token)).map((w) => w.distance_m), { timeout: 20_000 }).toEqual([5000]);
});
