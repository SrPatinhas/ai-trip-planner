import { z } from "zod";
import type { Money } from "./money";

export interface PriceCheck {
  at: string;
  /** The lowest price found for one traveller. */
  price: Money;
}

export interface PriceWatch {
  id: string;
  /** IATA airport codes, taken from the flights that were found. */
  from: string;
  to: string;
  departOn: string;
  returnOn: string;
  /** The last day of the watch. An older watch has none and runs until the trip. */
  endsOn?: string;
  /** Notify at or below this price for one traveller, in euros. */
  target: number;
  every: "day" | "week";
  /** Local time in `timeZone`, as HH:MM. */
  time: string;
  timeZone: string;
  scheduleId: string | null;
  /** Null once the watch has ended. It is set before `scheduleId`, so a watch that was never scheduled shows. */
  nextCheckAt: string | null;
  /** Latest last. */
  history: PriceCheck[];
  /** What this route usually costs, as Google Flights reports it. */
  typical: [low: number, high: number] | null;
  /** The price that the user was last told about, so that they hear about each drop once. */
  notifiedAt: number | null;
  /** Names that drop, so that a late notification is not taken for a newer drop to the same price. */
  dropId: string | null;
  /** Why the latest check failed. */
  problem: string | null;
}

export const watchRequestSchema = z.object({
  target: z.number().positive().max(100_000),
  every: z.enum(["day", "week"]),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export type WatchRequest = z.infer<typeof watchRequestSchema>;

/** Why a browser that forgets its trip gets no watch: nobody could stop it. */
export const NOT_SAVED =
  "I can't watch prices here, because this browser isn't saving data. After a refresh, you couldn't stop the watch.";

export const WATCHED_ELSEWHERE =
  "You are already watching a price in another trip. Stop that watch first, because each browser can have one.";

/** Said in a trip that watched a price before the app knew that another trip of its browser does too. */
export const WATCH_ENDED_ELSEWHERE =
  "I stopped watching the price here, because you are watching one in another trip and each browser can have one.";

export const NOT_REPORTED =
  "I can't watch prices yet, because I don't know whether this browser saves the trip. Try again in a moment.";

/** A watch ends after this long, so that a trip far away does not keep one of the few places. */
export const MAX_WATCH_DAYS = 60;

export const MAX_HISTORY = 60;

export function isTimeZone(timeZone: unknown): timeZone is string {
  try {
    return typeof timeZone === "string" && Boolean(new Intl.DateTimeFormat("en", { timeZone }));
  } catch {
    return false;
  }
}

/** Decides whether a price is news: at or below the target, and lower than the last one reported. */
export function readDrop(
  watch: PriceWatch,
  price: number,
): Pick<PriceWatch, "notifiedAt" | "dropId"> & { notify: boolean } {
  if (price > watch.target) return { notify: false, notifiedAt: null, dropId: null };
  const notify = watch.notifiedAt === null || price < watch.notifiedAt;
  return notify
    ? { notify, notifiedAt: price, dropId: crypto.randomUUID() }
    : { notify, notifiedAt: watch.notifiedAt, dropId: watch.dropId };
}

/** The date in a time zone, as YYYY-MM-DD. */
export const localDate = (moment: Date, timeZone: string): string =>
  new Date(moment.getTime() + offsetAt(moment.getTime(), timeZone)).toISOString().slice(0, 10);

/** The first moment after `after` when it is `time` in `timeZone`, starting `days` after the local date. */
export function nextCheck(after: Date, time: string, timeZone: string, days = 0): Date {
  const date = new Date(`${localDate(after, timeZone)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  for (;;) {
    const moment = toMoments(date.toISOString().slice(0, 10), time, timeZone).find((found) => found > after);
    if (moment) return moment;
    date.setUTCDate(date.getUTCDate() + 1);
  }
}

const ONE_DAY = 24 * 3_600_000;

/**
 * Turns a local date and time into moments, earliest first. There are two when
 * the clock goes back and shows the same time twice. When it goes forward and
 * skips the time, the moment is as far after the change as the time was.
 */
function toMoments(date: string, time: string, timeZone: string): Date[] {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  // The offsets on both sides of a change, if there is one near this time.
  const [before, after] = [offsetAt(asUtc - ONE_DAY, timeZone), offsetAt(asUtc + ONE_DAY, timeZone)];
  const found = [...new Set([before, after])]
    .map((offset) => ({ moment: asUtc - offset, offset }))
    .filter(({ moment, offset }) => offsetAt(moment, timeZone) === offset)
    .map(({ moment }) => moment)
    .sort((a, b) => a - b);
  return (found.length > 0 ? found : [asUtc - before]).map((moment) => new Date(moment));
}

/** How far the time zone is ahead of UTC at a moment, in milliseconds. */
function offsetAt(moment: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(moment);
  const part = (type: string) => parts.find((found) => found.type === type)!.value;
  const local = Date.parse(
    `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}Z`,
  );
  return local - Math.floor(moment / 1000) * 1000;
}
