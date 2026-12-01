/**
 * The English catalog, the source of truth for every key. One file per area of
 * the app so the catalog stays navigable; a key lives in exactly one file
 * (i18n.test.ts checks), under that file's prefixes.
 */
import core from "./core";
import general from "./general";
import log from "./log";
import progress from "./progress";
import settings from "./settings";
import social from "./social";

export const PARTS = { core, general, log, progress, settings, social };

export const en = { ...core, ...general, ...log, ...progress, ...settings, ...social };
