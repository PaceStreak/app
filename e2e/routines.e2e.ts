import { expect, test } from "@playwright/test";
import { API, auth, newAccount, signIn } from "./helpers";

async function routineWithOneExercise(token: string) {
  const lib = await (await fetch(`${API}/library`, { headers: auth(token) })).json();
  const exercise = (lib.exercises as { id: string; load_type: string }[]).find((e) => e.load_type === "weight")!;
  const res = await fetch(`${API}/routines`, {
    method: "POST",
    headers: auth(token),
    body: JSON.stringify({ name: "Push day", discipline: "strength", items: [{ exercise_id: exercise.id, sets: 3, reps_min: 5, reps_max: 8 }] }),
  });
  expect(res.ok).toBe(true);
  return (await res.json()) as { id: string };
}

test("a routine takes a half-point RPE", async ({ page }) => {
  const { email, token } = await newAccount("rpe");
  const routine = await routineWithOneExercise(token);
  await signIn(page, email);
  await page.goto(`/routines/${routine.id}`);
  const rpe = page.getByLabel("RPE");
  await rpe.pressSequentially("8.5");
  await expect(rpe).toHaveValue("8.5");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/routines$/);
  const saved = (await (await fetch(`${API}/routines`, { headers: auth(token) })).json()).find((r: { id: string }) => r.id === routine.id);
  expect(saved.items[0].target_rpe).toBe(8.5);
});

test("edits in the routine editor survive the routines list arriving from the server", async ({ page, context }) => {
  const { email, token } = await newAccount("rtnedit");
  const routine = await routineWithOneExercise(token);
  await signIn(page, email);
  await page.goto("/routines");
  await expect(page.getByText("Push day")).toBeVisible(); // now kept on the device too
  // A slow connection: the editor opens from the device's copy, and the server's list comes later.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await context.route(`${new URL(API).origin}/v1/routines`, async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto(`/routines/${routine.id}`);
  const name = page.getByLabel("Routine name");
  await expect(name).toHaveValue("Push day");
  await name.fill("Push day A");
  const arrived = page.waitForResponse((r) => r.url().endsWith("/v1/routines"));
  release();
  await arrived;
  await page.waitForTimeout(500);
  await expect(name).toHaveValue("Push day A");
});
