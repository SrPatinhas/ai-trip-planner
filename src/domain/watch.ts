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
  /** Notify at or below this price for one traveller, in euros. */
  target: number;
  every: "day" | "week";
  /** Local time in `timeZone`, as HH:MM. */
  time: string;
  timeZone: string;
  scheduleId: string | null;
  /** Null once the watch has ended. */
  nextCheckAt: string | null;
  /** Latest last. */
  history: PriceCheck[];
  /** What this route usually costs, as Google Flights reports it. */
  typical: [low: number, high: number] | null;
  /** The price that the user was last told about, so that they hear about each drop once. */
  notifiedAt: number | null;
  /** Why the latest check failed. */
  problem: string | null;
}

export const watchRequestSchema = z.object({
  target: z.number().positive().max(100_000),
  every: z.enum(["day", "week"]),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
});
export type WatchRequest = z.infer<typeof watchRequestSchema>;

export const MAX_HISTORY = 60;

export function isTimeZone(timeZone: unknown): timeZone is string {
  try {
    return typeof timeZone === "string" && Boolean(new Intl.DateTimeFormat("en", { timeZone }));
  } catch {
    return false;
  }
}

/** Decides whether a price is news: at or below the target, and lower than the last one reported. */
export function readDrop(watch: PriceWatch, price: number): { notify: boolean; notifiedAt: number | null } {
  if (price > watch.target) return { notify: false, notifiedAt: null };
  const notify = watch.notifiedAt === null || price < watch.notifiedAt;
  return { notify, notifiedAt: notify ? price : watch.notifiedAt };
}

/** The first moment after `after` when it is `time` in `timeZone`, starting `days` after the local date. */
export function nextCheck(after: Date, time: string, timeZone: string, days = 0): Date {
  const localDate = new Date(after.getTime() + offsetAt(after.getTime(), timeZone));
  localDate.setUTCHours(0, 0, 0, 0);
  localDate.setUTCDate(localDate.getUTCDate() + days);
  for (;;) {
    const moment = toMoment(localDate.toISOString().slice(0, 10), time, timeZone);
    if (moment > after) return moment;
    localDate.setUTCDate(localDate.getUTCDate() + 1);
  }
}

/** Turns a local date and time into a moment. The offset is read twice because it can change with summer time. */
function toMoment(date: string, time: string, timeZone: string): Date {
  const asUtc = Date.parse(`${date}T${time}:00Z`);
  const guess = asUtc - offsetAt(asUtc, timeZone);
  return new Date(asUtc - offsetAt(guess, timeZone));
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
