/**
 * The English catalog, the source of truth for every key. One file per area
 * of the app so the catalog stays navigable; a key lives in exactly one file
 * (i18n.test.ts checks), under that file's prefixes.
 *
 * `core` ships in the first download: everything a signed-out screen, the
 * splash and the error screen show. The other areas (most of the catalog)
 * load in parallel at start-up (`./areas`), and signed-in screens wait for
 * them behind the splash, so the sign-in page doesn't carry them.
 */
import type general from "./general";
import type log from "./log";
import type progress from "./progress";
import type settings from "./settings";
import type social from "./social";

export { default as core } from "./core";

/** Every English message, for the key type; only `core` is bundled here. */
export type EnglishCatalog = typeof import("./core").default &
  typeof general &
  typeof log &
  typeof progress &
  typeof settings &
  typeof social;
