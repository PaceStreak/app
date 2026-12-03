// Local calendar helpers. Dates travel as "YYYY-MM-DD" strings in the user's
// own timezone (the API computes local_date the same way), and are only ever
// turned into Date objects at noon UTC to dodge DST edges.

import { getLocale, t } from "./i18n";

const DAY = 86_400_000;

const weekdayCache = new Map<string, string[]>();
/**
 * Weekday names, Monday first (matching weekday() and days_mask), in the
 * active language: "Mon" ... "Sun", or "Monday" ... "Sunday".
 */
export function weekdayNames(style: "short" | "long"): string[] {
  const key = `${getLocale()}:${style}`;
  let names = weekdayCache.get(key);
  if (!names) {
    const fmt = new Intl.DateTimeFormat(getLocale(), { weekday: style, timeZone: "UTC" });
    // 2024-01-01 was a Monday.
    names = Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i, 12))));
    weekdayCache.set(key, names);
  }
  return names;
}

export function parseDay(iso: string): Date {
  return new Date(`${iso}T12:00:00Z`);
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** A real "YYYY-MM-DD" day: a value from a link or a param, checked before date maths throws on it. */
export function isDay(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = parseDay(value);
  return !Number.isNaN(d.getTime()) && isoDay(d) === value;
}

export function addDays(iso: string, n: number): string {
  return isoDay(new Date(parseDay(iso).getTime() + n * DAY));
}

/** 0 = Monday ... 6 = Sunday, matching Python's date.weekday(). */
export function weekday(iso: string): number {
  return (parseDay(iso).getUTCDay() + 6) % 7;
}

export function weekStart(iso: string, startsOn: number): string {
  return addDays(iso, -((weekday(iso) - startsOn + 7) % 7));
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY);
}

export function localToday(tz?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return isoDay(new Date());
  }
}

/**
 * Today for a screen that has the server's answer too. The server's "today"
 * comes with the stats, which this device keeps and shows offline - after
 * midnight that copy still says yesterday, and a habit ticked on "today"
 * went to yesterday. The later of the two is right: a stale copy is only
 * ever behind, and a device clock that's behind loses to the server.
 */
export function currentDay(serverToday: string | undefined, tz?: string): string {
  const local = localToday(tz);
  return serverToday && serverToday > local ? serverToday : local;
}

export function localDateOf(instant: Date, tz?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
  } catch {
    return isoDay(instant);
  }
}

/**
 * The instant it is `hour`:00 on `date` in `tz` (the profile's zone, not
 * the device's). The server files a session under the day its start falls
 * on in the profile's zone, so "yesterday evening" has to be built there: a
 * device clock set elsewhere put it on the wrong day.
 */
export function zonedTime(date: string, hour: number, tz?: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour);
  const offset = (at: number) => {
    try {
      const p = Object.fromEntries(
        new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
          .formatToParts(new Date(at))
          .map((x) => [x.type, Number(x.value)]),
      );
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at;
    } catch {
      return 0;
    }
  };
  // Twice, so a guess that lands across a DST change settles on the right side.
  const first = wall - offset(wall);
  return new Date(wall - offset(first));
}

export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const monthDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

export const fmtMonthDay = (iso: string) => monthDay.format(parseDay(iso));
export const fmtFullDay = (iso: string) => fullDay.format(parseDay(iso));

const monthYear = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
export const fmtMonthYear = (iso: string) => monthYear.format(parseDay(iso));
/** A projected date: the day when it's within a few months, the month and
 * year when it's further off - a weekday a year away is false precision, and
 * a date without its year is simply misleading. */
export function fmtProjected(iso: string, today: string): string {
  return daysBetween(today, iso) <= 120 ? fmtFullDay(iso) : monthYear.format(parseDay(iso));
}

/** "Today", "Yesterday", "Tuesday", or "Mar 4" for older. */
export function relativeDay(iso: string, today: string): string {
  const diff = daysBetween(iso, today);
  if (diff === 0) return t("dates.today");
  if (diff === 1) return t("dates.yesterday");
  if (diff > 1 && diff < 7) return fullDay.format(parseDay(iso)).split(",")[0];
  return fmtMonthDay(iso);
}

type Elapsed = { unit: "now" } | { unit: "m" | "h" | "d"; n: number } | { unit: "date"; date: string };

function elapsed(isoInstant: string): Elapsed {
  const sec = (Date.now() - new Date(isoInstant).getTime()) / 1000;
  if (sec < 60) return { unit: "now" };
  if (sec < 3600) return { unit: "m", n: Math.floor(sec / 60) };
  if (sec < 86400) return { unit: "h", n: Math.floor(sec / 3600) };
  if (sec < 604800) return { unit: "d", n: Math.floor(sec / 86400) };
  // The day it was where the reader is, not in UTC: 20:00Z is already
  // tomorrow in India.
  return { unit: "date", date: fmtMonthDay(localDateOf(new Date(isoInstant))) };
}

const SHORT = { m: "dates.minutesShort", h: "dates.hoursShort", d: "dates.daysShort" } as const;

/** Compact labels: "just now", "5m", "3h", "2d", or "12 Sept" after a week. */
export function timeAgo(isoInstant: string): string {
  const e = elapsed(isoInstant);
  if (e.unit === "now") return t("dates.justNow");
  if (e.unit === "date") return e.date;
  return t(SHORT[e.unit], { n: String(e.n) });
}

/**
 * For sentences: "just now", "5m ago", "3d ago", or "on 12 Sept" once it's
 * over a week. timeAgo() alone is for compact labels; appending "ago" to it
 * produced "just now ago" and "12 Sept ago".
 */
export function ago(isoInstant: string): string {
  const e = elapsed(isoInstant);
  if (e.unit === "now") return t("dates.justNow");
  if (e.unit === "date") return t("dates.on", { date: e.date });
  return t("dates.ago", { time: t(SHORT[e.unit], { n: String(e.n) }) });
}

export function timeOfDay(isoInstant: string): string {
  return new Date(isoInstant).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** A datetime-local input value for an instant, in the browser's zone. */
export function toLocalInput(isoInstant: string): string {
  const d = new Date(isoInstant);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * The instant a datetime-local input names, or null when it names none: the
 * field cleared (new Date("") is Invalid Date, whose toISOString() throws) or
 * a time typed past the input's max - more than a few minutes ahead, which
 * the server refuses for a session anyway.
 */
export function instantFromInput(value: string, now = Date.now()): Date | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime()) || d.getTime() > now + 10 * 60_000) return null;
  return d;
}

export function uuid(): string {
  // uuid v7: time-ordered, like the API's own ids, so a client-minted
  // workout id sorts correctly among server-minted ones.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const ms = BigInt(Date.now());
  for (let i = 0; i < 6; i++) bytes[i] = Number((ms >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
