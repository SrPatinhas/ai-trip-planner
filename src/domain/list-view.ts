import type { FlightOffer } from "./flights";
import { fullPrice, type StayOffer } from "./stays";

/** How a list is sorted, and what an option must have to be in it. */
export interface ListView {
  sort: string;
  only: string[];
}

/** The two lists with options to choose from. */
export type ListName = "flights" | "stays";
type Offers = { flights: FlightOffer; stays: StayOffer };

interface Sort<Option> {
  label: string;
  /** In a sentence: "these are the 5 ... flights". */
  said: string;
  /** Low values come first. `all` is every option that was found. */
  rank: (option: Option, all: Option[]) => number;
}
interface Filter<Option> {
  label: string;
  /** In a sentence: "flights that ...". */
  said: string;
  test: (option: Option) => boolean;
}
type Rules<Option> = { sorts: Record<string, Sort<Option>>; filters: Record<string, Filter<Option>> };

export const FLIGHT_SORTS = ["cheapest", "fastest", "recommended"] as const;
export const FLIGHT_FILTERS = ["direct", "bag", "refundable"] as const;
export const STAY_SORTS = ["cheapest", "rating"] as const;
export const STAY_FILTERS = ["refundable", "breakfast"] as const;

const minutes = ({ outbound, inbound }: FlightOffer): number =>
  (outbound.durationMinutes ?? Infinity) + (inbound.durationMinutes ?? Infinity);
const stops = ({ outbound, inbound }: FlightOffer): number => outbound.stops + inbound.stops;

/** What an hour of flying or a stop is worth next to the price. A fixed rule, so that the order can be explained. */
const DURATION_WEIGHT = 0.5;
const STOP_WEIGHT = 0.1;
function recommended(flight: FlightOffer, all: FlightOffer[]): number {
  const lowest = Math.min(...all.map(({ price }) => price.amount));
  const fastest = Math.min(...all.map(minutes));
  const duration = Number.isFinite(minutes(flight)) ? minutes(flight) / fastest : 3;
  return flight.price.amount / lowest + DURATION_WEIGHT * duration + STOP_WEIGHT * stops(flight);
}

const RULES: { [List in ListName]: Rules<Offers[List]> } = {
  flights: {
    sorts: {
      cheapest: { label: "Cheapest", said: "cheapest", rank: ({ price }) => price.amount },
      fastest: { label: "Fastest", said: "fastest", rank: minutes },
      recommended: { label: "Recommended", said: "recommended", rank: recommended },
    } satisfies Record<(typeof FLIGHT_SORTS)[number], Sort<FlightOffer>>,
    filters: {
      direct: { label: "Direct", said: "are direct", test: (flight) => stops(flight) === 0 },
      bag: { label: "Checked bag", said: "include a checked bag", test: ({ terms }) => (terms?.bags?.checked ?? 0) > 0 },
      refundable: { label: "Refundable", said: "can be refunded", test: ({ terms }) => terms?.refund?.allowed === true },
    } satisfies Record<(typeof FLIGHT_FILTERS)[number], Filter<FlightOffer>>,
  },
  stays: {
    sorts: {
      cheapest: { label: "Cheapest", said: "cheapest", rank: (stay) => fullPrice(stay).amount },
      rating: { label: "Best rated", said: "best rated", rank: ({ rating }) => -(rating ?? 0) },
    } satisfies Record<(typeof STAY_SORTS)[number], Sort<StayOffer>>,
    filters: {
      refundable: { label: "Refundable", said: "can be refunded", test: ({ refundable }) => refundable },
      breakfast: { label: "Breakfast", said: "include breakfast", test: ({ breakfast }) => breakfast === true },
    } satisfies Record<(typeof STAY_FILTERS)[number], Filter<StayOffer>>,
  },
};

/** How many options are on screen at once, so that they can be read out and compared. */
export const MAX_SHOWN = 5;
export const defaultView: ListView = { sort: "cheapest", only: [] };

const labels = (rules: Record<string, { label: string }>) => Object.entries(rules).map(([id, { label }]) => ({ id, label }));
export const sortsOf = (list: ListName) => labels(RULES[list].sorts);
export const filtersOf = (list: ListName) => labels(RULES[list].filters);

/** Whether this list knows the sort and every filter. */
export const canView = (list: ListName, { sort, only }: Partial<ListView>): boolean =>
  (sort === undefined || Object.hasOwn(RULES[list].sorts, sort)) &&
  (only ?? []).every((filter) => Object.hasOwn(RULES[list].filters, filter));

/** The options in the order and number that every screen shows, so that "the second one" is always the same. */
export function arrange<List extends ListName>(list: List, options: Offers[List][], { sort, only }: ListView): Offers[List][] {
  const { sorts, filters } = RULES[list] as Rules<Offers[List]>;
  const { rank } = sorts[sort] ?? sorts.cheapest!;
  const price = sorts.cheapest!.rank;
  return options
    .filter((option) => only.every((filter) => filters[filter]?.test(option) ?? true))
    .map((option) => ({ option, rank: rank(option, options), price: price(option, options) }))
    // Two unknown durations are both infinite, and their difference is no number.
    .sort((a, b) => (a.rank === b.rank ? a.price - b.price : a.rank - b.rank))
    .slice(0, MAX_SHOWN)
    .map(({ option }) => option);
}

/** The options that some view shows, cheapest first. A search can find hundreds, and the page only needs these. */
export function worthKeeping<List extends ListName>(list: List, options: Offers[List][]): Offers[List][] {
  const { sorts, filters } = RULES[list];
  const subsets = Object.keys(filters).reduce<string[][]>((all, filter) => [...all, ...all.map((only) => [...only, filter])], [[]]);
  const kept = new Set(subsets.flatMap((only) => Object.keys(sorts).flatMap((sort) => arrange(list, options, { sort, only }))));
  const price = (RULES[list] as Rules<Offers[List]>).sorts.cheapest!.rank;
  return [...kept].sort((a, b) => price(a, options) - price(b, options));
}

export const sortSaid = (list: ListName, { sort }: ListView): string => RULES[list].sorts[sort]?.said ?? "cheapest";

/** " that are direct and include a checked bag", or nothing without a filter. */
export function filtersSaid(list: ListName, { only }: ListView): string {
  const said = only.flatMap((filter) => RULES[list].filters[filter]?.said ?? []);
  return said.length ? ` that ${said.join(" and ")}` : "";
}
