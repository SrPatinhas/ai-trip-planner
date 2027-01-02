import type { FlightOffer } from "./flights";
import { formatDate, formatDateRange, formatMoney, plural } from "./format";
import { addUp, cheapest, type Money } from "./money";
import { fullPrice, type StayOffer } from "./stays";
import { addDays, nights, type StayType } from "./trip";

export const MAX_COMPARED = 4;
/** Two months with two departures a week. Each one takes a search for flights and one for stays. */
export const MAX_SEARCHED_DATES = 16;
export const MAX_DATES_PER_MONTH = 8;
export const MAX_COMPARED_NIGHTS = 60;

export const NIGHTS_QUESTION = "How many nights would you like to stay?";
export const WHICH_DATES = "Which one would you like? You can also choose another of the dates in a month.";

/** One of the things to compare, as it was asked for. Nothing in it is trusted yet. */
export interface AskedDates {
  /** YYYY-MM, for a whole month. */
  month?: string | null;
  departOn?: string | null;
  returnOn?: string | null;
}
export interface CompareRequest {
  options: AskedDates[];
  /** For every option that has no return date of its own. */
  nights?: number | null;
}

/** A month to look for a departure in, or one exact departure. */
export type DateWish = { month: string } | { departOn: string; returnOn: string | null };

/** What the prices in one currency come to, so that the days of a month can be added up. */
export interface Tally {
  currency: string;
  count: number;
  sum: number;
  lowest: number;
  highest: number;
}

export type TaskStatus = "waiting" | "searching" | "done" | "failed";
/** One search of an agent. */
export interface SearchTask {
  status: TaskStatus;
  prices: Tally[];
  problem: string | null;
  /** How many of the stays also charge a fee in another currency, which their price leaves out. */
  fees?: number;
  /** Separate amounts for the fees included in that count. */
  feePrices?: Tally[];
}

export interface SearchedDates {
  departOn: string;
  returnOn: string;
  flights: SearchTask;
  stays: SearchTask;
}

/** One month or one exact date, which one agent searches. */
export interface ResearchOption {
  id: string;
  /** What the user calls it: "May 2027", or the dates. */
  label: string;
  isMonth: boolean;
  dates: SearchedDates[];
}

/** What the prices are for. Another one of these makes them useless. */
export interface ResearchTrip {
  origin: string;
  destination: string;
  /** Where its stays are, when its airport has another name. */
  staysIn?: string;
  travellers: number;
  stayType: StayType;
  stayArea: string;
}

export interface DateResearch {
  id: string;
  /** "waiting" until the trip has what the search needs, and "stopped" when a restart cut it off. */
  status: "waiting" | "searching" | "ready" | "stopped";
  wishes: DateWish[];
  nights: number | null;
  /** Null until the search starts. */
  trip: ResearchTrip | null;
  /** True when the trip has more places, which the comparison leaves out. */
  onlyFirst: boolean;
  options: ResearchOption[];
  /** True when it was counted, but a place was not clear. Then it can start once more without counting again. */
  isPaid?: boolean;
  /** When a place was not clear: what the user called it, and what it can be. */
  unclear?: { place: string; choices: string[]; problem: string } | null;
}

export const noTask: SearchTask = { status: "waiting", prices: [], problem: null };

export const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const isDay = (value: unknown): value is string =>
  typeof value === "string" && DAY.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

const monthName = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const formatMonth = (month: string): string => monthName.format(new Date(`${month}-01T00:00:00Z`));

/** Keeps what makes sense of a request, or says why it can't be compared. */
export function readWishes(options: AskedDates[], today: string): { wishes: DateWish[] } | { problem: string } {
  const found = new Map<string, DateWish>();
  for (const { month, departOn, returnOn } of options) {
    if (isDay(departOn)) {
      if (departOn <= today) return { problem: "The departure date has to be after today." };
      if (returnOn && (!isDay(returnOn) || returnOn <= departOn)) return { problem: "The return date has to be after the departure date." };
      found.set(`${departOn} ${returnOn ?? ""}`, { departOn, returnOn: returnOn ?? null });
    } else if (month && MONTH.test(month)) {
      if (departuresIn(month, today).length === 0) return { problem: `There is no day left to leave in ${formatMonth(month)}.` };
      found.set(month, { month });
    }
  }
  const wishes = [...found.values()];
  if (wishes.length < 2) return { problem: "Name at least two months or dates, and I'll compare them." };
  if (wishes.length > MAX_COMPARED) return { problem: `I can compare ${MAX_COMPARED} months or dates at a time.` };
  return { wishes };
}

/** The Tuesdays and Fridays of a month that are still to come. */
export function departuresIn(month: string, today: string): string[] {
  const days: string[] = [];
  for (let day = `${month}-01`; day.startsWith(month); day = addDays(day, 1)) {
    if (day > today && [2, 5].includes(new Date(`${day}T00:00:00Z`).getUTCDay())) days.push(day);
  }
  return days;
}

/** As many of them as fit, from the first to the last and evenly spread. */
function spread<Item>(items: Item[], count: number): Item[] {
  if (items.length <= count) return items;
  if (count === 1) return [items[Math.floor(items.length / 2)]!];
  return Array.from({ length: count }, (_, index) => items[Math.round((index * (items.length - 1)) / (count - 1))]!);
}

/** What each agent has to search. Without a return date, `nights` says how long the stay is. */
export function planResearch(wishes: DateWish[], nights: number | null, today: string): ResearchOption[] {
  const months = wishes.filter((wish) => "month" in wish).length;
  const room = Math.min(MAX_DATES_PER_MONTH, Math.floor((MAX_SEARCHED_DATES - (wishes.length - months)) / Math.max(months, 1)));
  const dates = (departOn: string, returnOn?: string | null): SearchedDates => ({
    departOn,
    returnOn: returnOn ?? addDays(departOn, nights!),
    flights: noTask,
    stays: noTask,
  });
  return wishes.map((wish, index) => {
    const id = String(index + 1);
    if ("month" in wish) {
      return { id, label: formatMonth(wish.month), isMonth: true, dates: spread(departuresIn(wish.month, today), room).map((day) => dates(day)) };
    }
    const only = dates(wish.departOn, wish.returnOn);
    return { id, label: formatDateRange(only.departOn, only.returnOn), isMonth: false, dates: [only] };
  });
}

export const needsNights = ({ wishes, nights }: Pick<DateResearch, "wishes" | "nights">): boolean =>
  nights === null && wishes.some((wish) => "month" in wish || !wish.returnOn);

const WORDS = ["a", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const COUNT = `(\\d{1,2}|one|${WORDS.join("|")})`;
const LENGTH = new RegExp(`\\b${COUNT}[ -](night|week)s?\\b`, "i");
const BARE = new RegExp(`^${COUNT}[.!]?$`, "i");

/** "No 4 nights" is not one of them: in a call, that is "No, 4 nights". */
const REJECTED = new RegExp(`(?:(?<!\\bwhy )\\bnot|\\bnever|n['’]t)(?: (?:want|need|like|stay|be|to|for|just|only)){0,4} ${COUNT}[ -](?:night|week)s?\\b`, "gi");

/** Leaves out "not 4 nights". */
export const withoutRejectedLengths = (text: string): string => text.replace(REJECTED, " ");

/** Understands "4 nights" and "a week", and a number alone when that was the question. */
export function readNights(text: string, isAsked = false): number | null {
  const match = LENGTH.exec(withoutRejectedLengths(text)) ?? (isAsked ? BARE.exec(text.trim()) : null);
  if (!match) return null;
  const word = match[1]!.toLowerCase();
  const count = /\d/.test(word) ? Number(word) : word === "one" ? 1 : WORDS.indexOf(word) + 1;
  return validNights(match[2]?.toLowerCase() === "week" ? count * 7 : count);
}

/** Leaves the duration of the whole trip available when a message also describes stops. */
export function withoutStopLengths(text: string, stops: readonly { destination: string }[]): string {
  for (const { destination } of stops) {
    const name = destination.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!name) continue;
    const length = `[\\p{L}\\d]+[ -](?:nights?|days?|weeks?)`;
    const place = `(?<![\\p{L}\\p{N}])${name}(?![\\p{L}\\p{N}])`;
    text = text.replace(new RegExp(`\\b${length}\\s+(?:in|at)\\s+${place}|${place},?\\s+for\\s+${length}\\b`, "giu"), " ");
  }
  return text;
}

export const validNights = (nights: unknown): number | null =>
  typeof nights === "number" && Number.isInteger(nights) && nights >= 1 && nights <= MAX_COMPARED_NIGHTS ? nights : null;

/** Adds up prices, apart for each currency, because exchange rates are never guessed. */
export function tally(prices: Money[]): Tally[] {
  return merge(prices.map(({ amount, currency }) => ({ currency, count: 1, sum: amount, lowest: amount, highest: amount })));
}

function merge(tallies: Tally[]): Tally[] {
  const all = new Map<string, Tally>();
  for (const next of tallies) {
    const so = all.get(next.currency);
    all.set(
      next.currency,
      so
        ? { currency: so.currency, count: so.count + next.count, sum: so.sum + next.sum, lowest: Math.min(so.lowest, next.lowest), highest: Math.max(so.highest, next.highest) }
        : next,
    );
  }
  return [...all.values()];
}

/** The offers that fly on the days that were asked for. */
export const flightPrices = (offers: FlightOffer[], departOn: string, returnOn: string): Money[] =>
  offers
    .filter(({ outbound, inbound }) => outbound.departAt.startsWith(departOn) && inbound.departAt.startsWith(returnOn) && outbound.from !== outbound.to)
    .map(({ price }) => price);
const FEES_LEFT_OUT = "Some stays also charge a fee there in another currency, which is not in these prices.";
export const hasFees = ({ dates }: Pick<ResearchOption, "dates">): boolean => dates.some(({ stays }) => Boolean(stays.fees));
export function stayPrices(offers: StayOffer[]) {
  const fees = offers.flatMap(({ price, payAtStay }) => payAtStay && payAtStay.currency !== price.currency ? [payAtStay] : []);
  return { prices: tally(offers.map(fullPrice)), ...(fees.length && { fees: fees.length, feePrices: tally(fees) }) };
}

export function describeFees(options: ResearchOption[], format: (price: Money) => string = formatMoney): string | null {
  if (!options.some(hasFees)) return null;
  const fees = merge(options.flatMap(({ dates }) => dates.flatMap(({ stays }) => stays.feePrices ?? [])));
  const amounts = fees.map(({ currency, lowest, highest }) => {
    const low = format({ amount: lowest, currency });
    return lowest === highest ? low : `${low} to ${format({ amount: highest, currency })}`;
  });
  return amounts.length ? `${FEES_LEFT_OUT} Fees payable at the stay: ${new Intl.ListFormat("en").format(amounts)}.` : FEES_LEFT_OUT;
}

export interface PriceRange {
  lowest: Money;
  average: Money;
  highest: Money;
  /** How many prices these come from. */
  count: number;
  /** How many more there were in other currencies. */
  left: number;
}

/** The three prices in the currency that most of them have, or null when there are none. */
export function rangeOf(tallies: Tally[]): PriceRange | null {
  const [main, ...others] = merge(tallies).toSorted((a, b) => b.count - a.count || a.currency.localeCompare(b.currency));
  if (!main) return null;
  const { currency, count, sum, lowest, highest } = main;
  const price = (amount: number): Money => ({ amount, currency });
  return {
    lowest: price(lowest),
    average: price(Math.round((sum / count) * 100) / 100),
    highest: price(highest),
    count,
    left: others.reduce((total, other) => total + other.count, 0),
  };
}

export const rangesOf = ({ dates }: Pick<ResearchOption, "dates">) => ({
  flights: rangeOf(dates.flatMap(({ flights }) => flights.prices)),
  stays: rangeOf(dates.flatMap(({ stays }) => stays.prices)),
});

/** The lowest flight and stay of one date, and both together when they have one currency. */
export function lowestOf({ flights, stays }: Pick<SearchedDates, "flights" | "stays">) {
  const [flight, stay] = [rangeOf(flights.prices)?.lowest ?? null, rangeOf(stays.prices)?.lowest ?? null];
  const totals = flight && stay && !stays.fees ? addUp([flight, stay]) : [];
  return { flight, stay, total: totals.length === 1 ? totals[0]! : null };
}

/** The dates with the lowest flight and stay together. Null when no date has both. */
export function bestDates({ dates }: Pick<ResearchOption, "dates">): { dates: SearchedDates; total: Money } | null {
  const known = dates.flatMap((one) => {
    const { total } = lowestOf(one);
    return total ? [{ dates: one, total }] : [];
  });
  if (new Set(known.map(({ total }) => total.currency)).size !== 1) return null;
  return known.reduce((best, one) => (one.total.amount < best.total.amount ? one : best));
}

/** The dates that "Choose" takes: the best ones, or else the ones with the lowest flight, or the only ones. */
export function datesToTake(option: ResearchOption): SearchedDates | null {
  const flying = option.dates.filter((one) => lowestOf(one).flight);
  const lowest = cheapest(flying, (one) => lowestOf(one).flight!.amount);
  return bestDates(option)?.dates ?? lowest ?? (option.dates.length === 1 ? option.dates[0]! : null);
}

/** The option with the lowest total, when all have one and one is really lower. */
export function lowestOption(options: ResearchOption[]): string | null {
  // Without the fees, no total is certain.
  if (options.some(hasFees)) return null;
  const known = options.flatMap((option) => {
    const best = bestDates(option);
    return best ? [{ id: option.id, ...best.total }] : [];
  });
  if (known.length < 2 || known.length < options.length || new Set(known.map(({ currency }) => currency)).size > 1) return null;
  const [first, second] = known.toSorted((a, b) => a.amount - b.amount);
  return first!.amount < second!.amount ? first!.id : null;
}

const isSettled = ({ status }: SearchTask): boolean => status === "done" || status === "failed";
export const isDone = ({ flights, stays }: Pick<SearchedDates, "flights" | "stays">): boolean => isSettled(flights) && isSettled(stays);
/** How many of the dates have prices for both. */
export const answered = ({ dates }: Pick<ResearchOption, "dates">): number =>
  dates.filter(({ flights, stays }) => flights.status === "done" && stays.status === "done").length;
export const foundNothing = ({ options }: Pick<DateResearch, "options">): boolean =>
  options.every(({ dates }) => dates.every(({ flights, stays }) => flights.prices.length + stays.prices.length === 0));

/** One option in words, from search results only. */
export function describeResearch(option: ResearchOption): string {
  const { flights, stays } = rangesOf(option);
  const best = bestDates(option);
  const from = (what: string, price: Money | undefined) => (price ? `${what} from ${formatMoney(price)}` : `no ${what}`);
  const found = `${option.label}: ${from("flights", flights?.lowest)}, ${from("stays", stays?.lowest)}`;
  return best && option.isMonth ? `${found}, lowest together on ${formatDateRange(best.dates.departOn, best.dates.returnOn)} at ${formatMoney(best.total)}.` : `${found}${best ? `, ${formatMoney(best.total)} together` : ""}.`;
}

const TASKS: Record<TaskStatus, string> = { waiting: "waiting", searching: "searching", done: "found", failed: "none found" };

/** What an agent does with one date, for the list of its tasks. */
export function describeTask({ flights, stays }: SearchedDates): string {
  if (flights.status === "waiting") return "waiting";
  if (flights.status === "searching") return "searching flights";
  const first = `flights ${TASKS[flights.status]}`;
  return stays.status === "waiting" ? first : stays.status === "searching" ? `${first}, searching stays` : `${first}, stays ${TASKS[stays.status]}`;
}

/** How long an option is, and for how many. */
export function describeStay({ trip }: Pick<DateResearch, "trip">, { dates }: Pick<ResearchOption, "dates">): string {
  const [{ departOn, returnOn }] = dates as [SearchedDates];
  return [plural(nights({ checkIn: departOn, checkOut: returnOn }), "night"), ...(trip ? [plural(trip.travellers, "traveller")] : [])].join(", ");
}

const LEAD = /^(?:(?:ok|okay|yes|great|then|please)[,.!]? )*(?:(?:i'll|i will|we'll|we will|let's|i'd like to|i want to|we want to) )?(?:(?:take|have|choose|pick|select|book|leave|go(?: (?:with|for|in|on))?|i'd like|i want|i prefer|we prefer) )?(?:(?:in|on|the one (?:in|on)) )?(?:the )?/i;
const TAIL = /(?:,? (?:please|thanks|thank you|then|it is))*[.!]*$/i;
const plain = (text: string): string => text.toLowerCase().replaceAll("’", "'").replace(/(\d)(?:st|nd|rd|th)\b/g, "$1").replace(/[,.]/g, "").replace(/\s+/g, " ").trim();

/**
 * Which dates a plain sentence such as "let's take May" or "the 18th of May"
 * chooses. A month stands for its best dates. Null when it is anything else.
 */
export function namedDates(text: string, options: ResearchOption[]): { option: string; departOn: string | null } | null {
  const said = plain(text.trim().replace(/\s+/g, " ").replaceAll("’", "'").replace(LEAD, "").replace(TAIL, "")).replace(" of ", " ");
  if (!said) return null;
  const matches = new Map<string, { option: string; departOn: string | null }>();
  for (const option of options) {
    const [month, year] = formatMonth(option.dates[0]!.departOn.slice(0, 7)).toLowerCase().split(" ") as [string, string];
    const names = option.isMonth ? [month, month.slice(0, 3), `${month} ${year}`] : [plain(option.label)];
    if (names.includes(said)) matches.set(option.id, { option: option.id, departOn: null });
    for (const { departOn } of option.dates) {
      const day = String(Number(departOn.slice(8)));
      const [weekday] = formatDate(departOn).toLowerCase().split(",") as [string];
      const ways = [month, month.slice(0, 3)].flatMap((name) => [`${day} ${name}`, `${name} ${day}`, `${day} ${name} ${year}`, `${name} ${day} ${year}`]);
      if ([...ways, ...ways.map((way) => `${weekday} ${way}`), departOn].includes(said)) matches.set(`${option.id} ${departOn}`, { option: option.id, departOn });
    }
  }
  // "May" when two of the options are in May says too little.
  return matches.size === 1 ? [...matches.values()][0]! : null;
}
