/**
 * Translation scaffolding.
 *
 * English is the only language today; this exists so adding a second one is
 * a data change, not a refactor. The rules:
 *
 * - Every message has a stable dotted key and lives in the English catalog,
 *   src/locales/en/ (one file per area of the app). It is the source of
 *   truth and defines the key type, so a missing or misspelt key is a type
 *   error, not a blank label in production.
 * - Interpolation is `{name}`. Plurals use Intl.PluralRules categories
 *   (`one`, `other`, and whatever else a language needs) - never `n === 1`,
 *   which is wrong for most of the world's languages.
 * - Numbers and dates go through Intl with the active locale. Stored values
 *   stay in kg/metres/ISO dates; only display changes (see units.ts).
 *
 * Every screen takes its text from the catalog; i18n.guard.test.ts fails the
 * build on hard-coded JSX text or a literal visible prop in any .tsx file.
 * Weekday names come from Intl in the active language, and dates from Intl
 * in the browser's locale (dates.ts), so "1 Dec" or "Dec 1" follows the
 * phone's settings. What stays English on purpose: the brand, unit symbols
 * (kg, km, ...), and names the API or the exercise catalog sends.
 *
 * Sentences with links or emphasis inside use tags in the message
 * ("agree to the <terms>terms</terms>") and `rich()` from i18n-rich.tsx,
 * so a translation can move the link to wherever its grammar needs it.
 */

import { core, type EnglishCatalog } from "../locales/en";
import type { Message, Plural } from "../locales/types";
import { loadChunk } from "./chunks";

export type MessageKey = keyof EnglishCatalog;
type Catalog = Partial<Record<MessageKey, Message>>;

// English starts with the core messages; loadMessages() adds the rest.
const en: Catalog = { ...core };

// Additional languages register here: `de: () => import("../locales/de")`.
// Loaded lazily so a language nobody uses costs nothing to download.
const catalogs: Record<string, Catalog> = { en };

let loading: Promise<void> | null = null;
let loaded = false;
const readyListeners = new Set<() => void>();

/**
 * Load the rest of the English catalog (everything outside `core`). Started
 * at boot; signed-in screens wait for it (`messagesLoaded`). A failed load
 * (offline before the service worker cached it) can be retried.
 */
export function loadMessages(): Promise<void> {
  loading ??= loadChunk(() => import("../locales/en/areas")).then(
    (m) => {
      Object.assign(en, m.default);
      loaded = true;
      readyListeners.forEach((l) => l());
    },
    (err: unknown) => {
      loading = null;
      throw err;
    },
  );
  return loading;
}

export function messagesLoaded(): boolean {
  return loaded;
}

export function onMessagesLoaded(fn: () => void): () => void {
  readyListeners.add(fn);
  return () => void readyListeners.delete(fn);
}

export const SUPPORTED = Object.keys(catalogs);

/** For tests: every catalog, by language. */
export const CATALOGS = catalogs;

function detect(): string {
  const wanted = typeof navigator !== "undefined" ? navigator.languages ?? [navigator.language] : [];
  for (const tag of wanted) {
    const base = tag?.toLowerCase().split("-")[0];
    if (base && catalogs[base]) return base;
  }
  return "en";
}

let locale = detect();
let plurals = new Intl.PluralRules(locale);

export function getLocale() {
  return locale;
}

export function setLocale(next: string) {
  if (!catalogs[next]) return;
  locale = next;
  plurals = new Intl.PluralRules(locale);
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}

function interpolate(text: string, vars: Record<string, string | number>) {
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? (typeof vars[name] === "number" ? formatNumber(vars[name] as number) : String(vars[name])) : match,
  );
}

/** A message in the active language, falling back to English per key. */
export function t(key: MessageKey, vars: Record<string, string | number> = {}): string {
  const message = catalogs[locale]?.[key] ?? en[key];
  // Only before loadMessages() finishes, which the screens that need it wait for.
  if (message === undefined) return "";
  if (typeof message === "string") return interpolate(message, vars);
  const count = typeof vars.count === "number" ? vars.count : 0;
  const form = (message as Plural)[plurals.select(count) as keyof Plural] ?? message.other;
  return interpolate(form, vars);
}

export function formatNumber(value: number, options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(locale, options).format(value);
}
