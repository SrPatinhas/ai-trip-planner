import { type Conditions, describeWeather } from "./climate";
import { chosenPlace, type PlaceOption } from "./place-choice";
import { cityOf } from "./cities";
import { departuresIn, formatMonth, isDay, MONTH } from "./date-research";
import { formatDateRange, formatMoney, plural } from "./format";
import type { Money } from "./money";
import type { Photo } from "./place";
import { addDays, MAX_TRAVELLERS, mergeDetails, emptyDetails } from "./trip";

/** What kind of place someone is in the mood for, when they have none in mind. */
export const MOODS = {
  famous: "Famous places",
  quiet: "Lesser-known places",
  nature: "Nature",
  beach: "Beach",
  city: "City life",
} as const;
export type Mood = keyof typeof MOODS;

/** What the user knows already. Either the place or the time is missing, and that is the surprise. */
export type Known = "place" | "month" | "date";

export interface DiscoverRequest {
  known: Known;
  place: string | null;
  /** YYYY-MM */
  month: string | null;
  departOn: string | null;
  nights: number;
  origin: string;
  travellers: number;
  mood: Mood | null;
}

export interface Source {
  title: string;
  url: string;
}

/** A place at a time of the year, and what speaks for it. */
export interface Idea {
  id: string;
  /** What the trip stores, such as "Tbilisi, Georgia". */
  place: string;
  departOn: string;
  returnOn: string;
  /** These three are written by the LLM, from the pages below. They never have a number. */
  title: string;
  why: string;
  todo: string[];
  sources: Source[];
  weather: Conditions | null;
  photo: Photo | null;
  /** The cheapest flight for everyone, from the flight provider. */
  flight: Money | null;
}

export interface Discovery {
  id: string;
  status: "searching" | "ready";
  /** What is happening now. */
  step: "web" | "ideas" | "checks";
  request: DiscoverRequest;
  ideas: Idea[];
  /** What was shown before, so that "others" are others: places, or months as YYYY-MM. */
  seen: string[];
}

export const MAX_IDEAS = 3;
export const MAX_DISCOVER_NIGHTS = 30;

export const WHICH_IDEA = "Which one would you like? You can also ask for other ideas.";

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/** Checks what the page sends. Places go through the rules of the trip, so private details and addresses are refused. */
export function readDiscovery(asked: Partial<Record<keyof DiscoverRequest, unknown>>, today: string): { request: DiscoverRequest } | { problem: string } {
  const { known, nights, travellers, month, departOn, mood } = asked;
  if (known !== "place" && known !== "month" && known !== "date") return { problem: "Say what you know already: the place, the month or the day." };
  if (known === "place" && !isText(asked.place)) return { problem: "Which place do you have in mind?" };
  if (!isText(asked.origin)) return { problem: "Where are you travelling from? I need it to look up flights." };
  if (typeof nights !== "number" || !Number.isInteger(nights) || nights < 1 || nights > MAX_DISCOVER_NIGHTS) return { problem: `The number of nights has to be between 1 and ${MAX_DISCOVER_NIGHTS}.` };
  if (typeof travellers !== "number" || !Number.isInteger(travellers) || travellers < 1 || travellers > MAX_TRAVELLERS) return { problem: `The number of travellers has to be between 1 and ${MAX_TRAVELLERS}.` };
  if (known === "month" && (typeof month !== "string" || !MONTH.test(month) || departuresIn(month, today).length === 0)) return { problem: "Choose a month that isn't over yet." };
  if (known === "date" && (!isDay(departOn) || departOn <= today)) return { problem: "The departure date has to be after today." };
  const { details, problems } = mergeDetails(emptyDetails, { origin: asked.origin, ...(known === "place" && { destination: asked.place }) }, today);
  if (problems.length > 0 || !details.origin || (known === "place" && !details.destination)) return { problem: problems.join(" ") || "I can't use that place. Try a city." };
  return {
    request: {
      known,
      place: known === "place" ? details.destination : null,
      month: known === "month" ? (month as string) : null,
      departOn: known === "date" ? departOn as string : null,
      nights,
      origin: details.origin,
      travellers,
      mood: known !== "place" && typeof mood === "string" && Object.hasOwn(MOODS, mood) ? (mood as Mood) : null,
    },
  };
}

/** The months of the next year that can still be left in, as YYYY-MM. */
export function nextMonths(today: string): string[] {
  const [year, month] = today.split("-").map(Number) as [number, number];
  return Array.from({ length: 13 }, (_, index) => new Date(Date.UTC(year, month - 1 + index, 1)).toISOString().slice(0, 7))
    .filter((candidate) => departuresIn(candidate, today).length > 0)
    .slice(0, 12);
}

/** The dates of a trip in this month: a Tuesday or Friday in its middle, which is as good as any to show a price. */
export function datesIn(month: string, nights: number, today: string): { departOn: string; returnOn: string } {
  const days = departuresIn(month, today);
  const departOn = days[Math.floor(days.length / 2)]!;
  return { departOn, returnOn: addDays(departOn, nights) };
}

/** What to look for on the web. It has nothing about the user but the place or the month. */
export function discoveryQueries({ known, place, month, departOn, mood }: DiscoverRequest): string[] {
  if (known === "place") return [`best time of year to visit ${place} by season`, `${place} festivals events and seasonal things to do by month`];
  const when = formatMonth(month ?? departOn!.slice(0, 7)).split(" ")[0]!;
  const kinds: Record<Mood, string> = {
    famous: `best famous destinations to visit in ${when}`,
    quiet: `underrated lesser-known destinations to visit in ${when}`,
    nature: `best nature and hiking destinations in ${when}`,
    beach: `best beach destinations in ${when}`,
    city: `best city breaks in ${when}`,
  };
  return [mood ? kinds[mood] : `best places to travel in ${when}`, `unusual places to travel in ${when} festivals and events`];
}

/** The name and the time on a card. When the place is known, the time is the surprise. */
export const ideaLabel = ({ known }: Pick<DiscoverRequest, "known">, { place, departOn }: Pick<Idea, "place" | "departOn">): string =>
  known === "place" ? formatMonth(departOn.slice(0, 7)) : place;

/** One line for the LLM and for a call, where nobody sees the cards. */
export const describeIdea = (request: DiscoverRequest, idea: Idea): string =>
  `${ideaLabel(request, idea)}: ${[idea.title, idea.weather && describeWeather(idea.weather), idea.flight && `flights from ${formatMoney(idea.flight)}`].filter(Boolean).join(", ")}`;

export function announceIdeas({ request, ideas }: Discovery): string {
  // "Siena, Italy, and Tokyo, Japan" is hard to follow, and the cards have the countries.
  const names = new Intl.ListFormat("en").format(ideas.map((idea) => (request.known === "place" ? ideaLabel(request, idea) : cityOf(idea.place))));
  const what = request.known === "place" ? `For ${request.place}, good times to go are ${names}.` : `For ${request.month ? formatMonth(request.month) : formatDateRange(ideas[0]!.departOn, ideas[0]!.returnOn)}, how about ${names}?`;
  const priced = ideas.filter(({ flight }) => flight).length;
  const prices = priced === ideas.length ? null : priced === 0 ? "I found no flight prices for them." : "I didn't find a flight price for each of them.";
  return [what, prices, WHICH_IDEA].filter(Boolean).join(" ");
}

export const describeRequest = ({ known, place, month, departOn, nights, origin, travellers, mood }: DiscoverRequest): string => {
  const what = known === "place" ? `the best time for ${place}` : `a place for ${month ? formatMonth(month) : formatDateRange(departOn!, addDays(departOn!, nights))}${mood ? ` (${MOODS[mood].toLowerCase()})` : ""}`;
  return `Surprise me with ${what}, ${plural(nights, "night")}, ${plural(travellers, "traveller")} from ${origin}.`;
};

/** The idea that a short answer chooses, by its number, place or month. */
export function chosenIdea(answer: string, { request, ideas }: Pick<Discovery, "request" | "ideas">): { idea: Idea; isNumber: boolean } | null {
  const options = ideas.map((idea): PlaceOption => {
    const label = ideaLabel(request, idea);
    const short = request.known === "place" ? label.split(" ")[0]! : cityOf(label);
    return { name: label, city: short, known: null, code: "", airport: "", at: null, km: null, about: null, guide: null, sights: [] };
  });
  const chosen = chosenPlace(answer.replace(/^\s*(?:in|let'?s (?:do|go in)) /i, ""), options, "destination");
  return chosen && { idea: ideas[options.indexOf(chosen.option)]!, isNumber: chosen.isNumber };
}

const SURPRISE =
  /^(?:(?:ok|okay|please|hi|hello|hey)[, ]+)?(?:(?:can|could|would) you )?(?:just )?(?:discover and )?surprise (?:me|us)(?: please)?[.!? ]*$|^(?:discover|(?:i|we) (?:want|would like) (?:to be surprised|a surprise))[.!? ]*$/i;
/** Only messages that say nothing else. The LLM reads the others. */
export const asksForSurprise = (text: string): boolean => SURPRISE.test(text.trim());

const OTHERS = /^(?:(?:show|give|find) (?:me|us) )?(?:(?:some |any |three )?(?:other|more|different|new)(?: ones?| ideas?| places?| months?)?|others|surprise (?:me|us) again|something else|none of (?:them|these|those))(?: please)?[.!? ]*$/i;
export const asksForOthers = (text: string): boolean => OTHERS.test(text.trim());
const CLOSE = /^(?:never ?mind|forget (?:it|about it)|(?:close|stop|end) (?:it|the (?:ideas|discovery|form))|no thanks?(?: you)?)[.!? ]*$/i;
export const asksToClose = (text: string): boolean => CLOSE.test(text.trim());
