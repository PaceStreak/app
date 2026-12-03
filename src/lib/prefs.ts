// Per-device preferences. localStorage is right here: these are
// conveniences for this browser, not account state, and every read is
// wrapped because storage can be unavailable (private mode, blocked site data).

export type Theme = "system" | "dark" | "light";
/** What the number on the home-screen icon means. */
export type BadgeMode = "unread" | "needed" | "habits" | "off";
export type TextSize = "default" | "large" | "larger";
export type Density = "comfortable" | "compact";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`ps.${key}`);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(`ps.${key}`, JSON.stringify(value));
  } catch {
    /* not persisted; fine */
  }
}

export const prefs = {
  theme: () => read<Theme>("theme", "system"),
  setTheme: (t: Theme) => {
    write("theme", t);
    applyTheme();
  },
  haptics: () => read<boolean>("haptics", true),
  setHaptics: (on: boolean) => write("haptics", on),
  sound: () => read<boolean>("sound", true),
  setSound: (on: boolean) => write("sound", on),
  autoRest: () => read<boolean>("autoRest", true),
  setAutoRest: (on: boolean) => write("autoRest", on),
  keepAwake: () => read<boolean>("keepAwake", true),
  setKeepAwake: (on: boolean) => write("keepAwake", on),
  badge: () => read<BadgeMode>("badge", "unread"),
  setBadge: (m: BadgeMode) => {
    write("badge", m);
    window.dispatchEvent(new Event("ps:badge"));
  },
  /** Fill an empty set with the suggestion rather than last time's numbers. */
  autofill: () => read<boolean>("autofill", false),
  setAutofill: (on: boolean) => write("autofill", on),
  /** Which strength-standards table to compare with; null hides them. */
  standards: () => read<"men" | "women" | null>("standards", null),
  setStandards: (v: "men" | "women" | null) => write("standards", v),
  /**
   * This device's mirror of the account's photo-backup setting (profile.photo_backup), for offline use.
   * The account wins whenever it can be read; src/lib/photos.ts keeps the two level.
   */
  photoBackup: () => read<boolean>("photoBackup", false),
  setPhotoBackup: (on: boolean) => write("photoBackup", on),
  /** The one-time move of a device-only "on" to the account has run on this device. */
  photoBackupMigrated: () => read<boolean>("photoBackupMigrated", false),
  setPhotoBackupMigrated: () => write("photoBackupMigrated", true),
  textSize: () => read<TextSize>("textSize", "default"),
  setTextSize: (v: TextSize) => {
    write("textSize", v);
    applyDisplay();
  },
  density: () => read<Density>("density", "comfortable"),
  setDensity: (v: Density) => {
    write("density", v);
    applyDisplay();
  },
  highContrast: () => read<boolean>("highContrast", false),
  setHighContrast: (on: boolean) => {
    write("highContrast", on);
    applyDisplay();
  },
  installDismissed: () => read<number>("installDismissed", 0),
  dismissInstall: () => write("installDismissed", Date.now()),
  dismissed: (key: string) => read<string[]>("dismissed", []).includes(key),
  dismiss: (key: string) => write("dismissed", keepDismissed([...read<string[]>("dismissed", []), key])),
};

/** A key for one day, week or month ("readiness:2026-12-01", "load:2026-12:0"). */
const DATED = /\d{4}-\d{2}/;

/**
 * Bounded, without losing the dismissals that last: cards hidden for a day
 * or a week add a key every time and only the newest 200 of those are kept,
 * while one-off ones ("getting-started", a coach card) are few and stay.
 */
function keepDismissed(keys: string[]): string[] {
  let over = keys.filter((k) => DATED.test(k)).length - 200;
  return keys.filter((k) => !(over > 0 && DATED.test(k) && over-- > 0)).slice(-1000);
}

const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: light)") : null;

function resolvedTheme(): "dark" | "light" {
  const t = prefs.theme();
  if (t !== "system") return t;
  return media?.matches ? "light" : "dark";
}

export function applyTheme() {
  const theme = resolvedTheme();
  document.documentElement.dataset.theme = theme;
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((m) => m.setAttribute("content", theme === "light" ? "#f3f4f5" : "#0a0a0b"));
}

media?.addEventListener("change", applyTheme);

/** Text size, density and contrast, as attributes styles.css keys off. */
export function applyDisplay() {
  const root = document.documentElement;
  root.dataset.text = prefs.textSize();
  root.dataset.density = prefs.density();
  root.dataset.contrast = prefs.highContrast() ? "high" : "standard";
}

export function haptic(pattern: number | number[] = 10) {
  if (!prefs.haptics()) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* unsupported */
  }
}
