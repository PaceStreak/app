import { expect, test } from "@playwright/test";
import { API, auth, newAccount, signIn } from "./helpers";

/**
 * A 320 px phone (the narrowest still sold) with long names and the app's largest text: nothing may push the
 * page wider than the screen, which on a phone means the whole app pans sideways under the thumb.
 */

const SCREENS = ["/", "/you", "/settings", "/settings/profile", "/settings/security", "/settings/privacy", "/habits", "/history", "/achievements", "/progress"];

for (const size of ["default", "larger"] as const) {
  test(`long names don't widen the page at 320 px, text size ${size}`, async ({ page }) => {
    // A long but ordinary address, and a display name that is one long word.
    const { email, token } = await newAccount("christopherwilliamson");
    const res = await fetch(`${API}/me/profile`, { method: "PATCH", headers: auth(token), body: JSON.stringify({ display_name: "Maximilianus-Bartholomaeus 👨‍👩‍👧‍👦" }) });
    expect(res.ok).toBe(true);
    const habit = await fetch(`${API}/habits`, { method: "POST", headers: auth(token), body: JSON.stringify({ name: "שתיית מים 💧 Wassertrinkengewohnheitsverfolgung" }) });
    expect(habit.ok).toBe(true);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addInitScript((s) => localStorage.setItem("ps.textSize", JSON.stringify(s)), size);
    await signIn(page, email);
    const wide: string[] = [];
    for (const path of SCREENS) {
      await page.goto(path);
      await page.waitForTimeout(1500);
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      if (width > 320) {
        const who = await page.evaluate(() =>
          Array.from(document.querySelectorAll<HTMLElement>("body *"))
            .filter((el) => el.getBoundingClientRect().right > 321 && [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim()))
            .slice(0, 3)
            .map((el) => `${el.tagName}.${String(el.getAttribute("class")).slice(0, 60)} "${(el.textContent ?? "").slice(0, 40)}"`),
        );
        wide.push(`${path}: ${width}px ${who.join(" | ")}`);
      }
    }
    expect(wide).toEqual([]);
  });
}
