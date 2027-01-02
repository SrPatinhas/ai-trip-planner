import { type Booking, isHeld } from "../domain/booking";
import type { DateResearch } from "../domain/date-research";
import type { Discovery } from "../domain/discovery";
import type { AddedExperience, Experience, Visit } from "../domain/experiences";
import type { FlightOffer } from "../domain/flights";
import { arrange, defaultView, type ListName, type ListView } from "../domain/list-view";
import { cheapest } from "../domain/money";
import type { Language } from "../domain/language";
import type { Place, Spot } from "../domain/place";
import type { PlaceQuestion } from "../domain/place-choice";
import type { StayOffer } from "../domain/stays";
import type { TransportLink } from "../domain/transport";
import type { PriceWatch } from "../domain/watch";
import { FIRST_STAY, plannedNights, type StayDates, stayKey, stayKeys, type Stop } from "../domain/stops";
import type { PlacedStay } from "../domain/summary";
import { emptyDetails, nights, type TripDetails } from "../domain/trip";
import type { Activity } from "./activity";
import { foundExperiences } from "./experiences";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  /** In English, which the planner works in. */
  text: string;
  /** The same in the user's language: what they wrote, or the translation of a reply. */
  local?: string;
  /** The language used for local text, when known for this message. */
  localLanguage?: Language;
  /** True while a reply still has to be translated. The page waits for that as long as the agent is busy. */
  pending?: true;
  /** Set when this is no answer, but says why there is none. */
  error?: {
    /** The message of the user that got no answer, which can be sent again. Null when it was a button. */
    messageId: string | null;
    /** The list that the user had on screen then, because a number only counts for that one. */
    seen: string | null;
  };
}

/** The error that a message of the user ended in, or null. */
export const errorOf = (messages: ChatMessage[], id: string): ChatMessage | null => messages.find(({ error }) => error?.messageId === id) ?? null;

/** One searchable part of the trip. */
export interface Choice<Option> {
  status: "idle" | "searching" | "ready" | "failed";
  options: Option[];
  selectedId: string | null;
  /** Names the search that found the options, so that a choice from an older list is not mixed up. */
  searchId: string | null;
  /** What was searched for. Another version of the app may have changed the trip since. */
  inputs: string | null;
  /** Why the search failed, for the user. */
  problem: string | null;
  /** When it failed because a place was not clear: what the user called it, and what it can be. */
  unclear?: { place: string; choices: string[] } | null;
}

/** The end of the trip that the flight search or a comparison asks about, or null. */
export function unclearPlace({ flights, details, research, placeQuestion }: Pick<TripState, "flights" | "details"> & Partial<Pick<TripState, "research" | "placeQuestion">>): { field: "origin" | "destination"; choices: string[] } | null {
  const question = openPlace({ details, placeQuestion });
  if (question) return question.options.length > 0 ? { field: question.field, choices: question.options.map(({ name }) => name) } : null;
  const unclear = research?.status === "waiting" ? research.unclear : flights.status === "failed" ? flights.unclear : null;
  if (!unclear) return null;
  const { place, choices } = unclear;
  const field = details.destination === place ? "destination" : details.origin === place ? "origin" : null;
  return field && { field, choices };
}

/** The place that the user has to choose before anything is searched, or null. A question about a place that has left the trip is over. */
export const openPlace = ({ placeQuestion, details }: Pick<TripState, "details"> & Partial<Pick<TripState, "placeQuestion">>): PlaceQuestion | null =>
  placeQuestion && details[placeQuestion.field] === placeQuestion.place ? placeQuestion : null;

/** The place to search for stays at the destination. */
export const staysIn = ({ stayTown, details }: Pick<TripState, "stayTown" | "details">): string | null =>
  stayTown && stayTown.destination === details.destination ? stayTown.name : details.destination;

/** A bare stop needs the country found by its stay search before it can be pinned. */
export const stopMapContext = (destination: string | null, stop: Stop): string =>
  JSON.stringify([destination, stop.destination, stop.area]);

export function stopMapName(trip: Pick<TripState, "details" | "stopMapLocations" | "demo">, stop: Stop): string | null {
  if (trip.demo || stop.destination.includes(",")) return stop.destination;
  const found = trip.stopMapLocations?.[stop.id];
  return found?.context === stopMapContext(trip.details.destination, stop) ? found.name : null;
}

export const noChoice = { status: "idle", options: [], selectedId: null, searchId: null, inputs: null, problem: null } satisfies Choice<never>;

/** One set of dates for the trip, with what was found for them. Everything else about the trip is shared. */
export interface DateOption {
  id: string;
  /** What the user calls it: A, B, C or D. It stays the same while the option is there. */
  letter: string;
  departOn: string | null;
  returnOn: string | null;
  flights: Choice<FlightOffer>;
  transport: Choice<TransportLink>;
  stays: Choice<StayOffer>;
  /** The stays at the stops, by their keys. */
  moreStays?: Record<string, Choice<StayOffer>>;
}

/** Everything the browser sees. It is sent to the page, so it must never hold personal data. */
export interface TripState {
  version: 1;
  /** Tells this trip from a later one under the same browser ID. */
  tripId: string;
  /** True when the app runs without accounts, on invented data. */
  demo: boolean;
  /** True while the agent is working on an answer. */
  busy: boolean;
  /** True once the user has cleared the trip. Nothing can change it after that. */
  cleared: boolean;
  messages: ChatMessage[];
  /** What the user writes and reads in the chat. */
  language: Language;
  /** What is known about the destination. It can be about an earlier one while the lookup runs, so use `placeOf`. */
  place: Place | null;
  /** Where the start, the destination and the stops are, as far as that is known. It can have names that have left the trip. Use `spotOf`. */
  spots: Spot[];
  /** Country-qualified lookup names from the current stay search, keyed by stop ID. */
  stopMapLocations?: Record<string, { context: string; name: string | null }>;
  /** A start or destination that is not one clear place, with what it can be. Use `openPlace`. */
  placeQuestion: PlaceQuestion | null;
  /** Where the stays of a chosen destination are, when its airport has another name. Use `staysIn`. */
  stayTown: { destination: string; name: string } | null;
  /** The date option that the trip uses now. Its dates and searches are the ones below. */
  option: Pick<DateOption, "id" | "letter">;
  /** The other date options. Choosing one swaps it with the trip's own. */
  alternatives: DateOption[];
  /** True while the chat shows the date options to choose from. */
  comparing: boolean;
  /** Months or dates that agents compare, before one of them becomes the dates of the trip. */
  research: DateResearch | null;
  /** How each list is sorted and filtered. It is kept here, so that a number means the same in the chat, in a call and on the page. */
  views: Record<ListName, ListView>;
  details: TripDetails;
  /** True while the chat shows the trip as a form to fill in. */
  filling?: boolean;
  /** True while the chat asks what the user knows already, to surprise them with the rest. */
  discovering?: boolean;
  /** Ideas for a trip, before one of them becomes its place and dates. */
  discovery?: Discovery | null;
  /** The places after the first destination, in the order of the trip. Every date option has the same ones. */
  stops: Stop[];
  flights: Choice<FlightOffer>;
  /** Links only, so nothing is ever selected here. */
  transport: Choice<TransportLink>;
  /** The stay at the first destination. */
  stays: Choice<StayOffer>;
  /** The stays at the stops, by their keys. */
  moreStays: Record<string, Choice<StayOffer>>;
  /** What the last search for things to do found, and where and when it looked. */
  experiences: Choice<Experience> & { visit: Visit | null };
  /** What the user added. It stays when the plan changes, but only counts while it fits. */
  added: AddedExperience[];
  /** The latest booking run, or null before the first one. */
  booking: Booking | null;
  watch: PriceWatch | null;
  /** What happened to the trip, oldest first. */
  activity: Activity[];
  /** The browser's time zone, such as "Europe/Lisbon". */
  timeZone: string;
  /** True when the browser could not save its ID, so that a refresh loses this trip. Null until it says so. */
  temporary: boolean | null;
}

/** The type of the message that tells browsers that nothing of the trip is left on the server. */
export const TRIP_DELETED = "trip-deleted";

export const MAX_MESSAGES = 100;
export const MAX_MESSAGE_LENGTH = 1000;

/** The first message. An empty chat shows its text in the middle, and no message. */
const WELCOME_ID = "welcome";
export const WELCOME =
  "Tell me about your trip: where you're going, from where, when, how many of you and your budget. I'll ask for anything that's missing.";
/** The messages to show. A reply that is still being translated would change under the eyes of the user. */
export const shownMessages = ({ messages, busy }: Pick<TripState, "messages" | "busy">): ChatMessage[] =>
  withoutWelcome(messages).filter(({ pending }) => !pending || !busy);
export const withoutWelcome = (messages: ChatMessage[]): ChatMessage[] => messages.filter(({ id }) => id !== WELCOME_ID);

export const initialTripState: TripState = {
  version: 1,
  tripId: "",
  demo: false,
  busy: false,
  cleared: false,
  messages: [
    {
      id: WELCOME_ID,
      role: "assistant",
      text: WELCOME,
    },
  ],
  language: "en",
  place: null,
  spots: [],
  placeQuestion: null,
  stayTown: null,
  option: { id: "first", letter: "A" },
  alternatives: [],
  comparing: false,
  research: null,
  views: { flights: defaultView, stays: defaultView },
  details: emptyDetails,
  stops: [],
  flights: noChoice,
  transport: noChoice,
  stays: noChoice,
  moreStays: {},
  experiences: { ...noChoice, visit: null },
  added: [],
  booking: null,
  watch: null,
  activity: [],
  timeZone: "UTC",
  temporary: null,
};

export const selected = <Option extends { id: string }>(choice: Choice<Option>): Option | null =>
  choice.options.find(({ id }) => id === choice.selectedId) ?? null;

/** What a trip has to say about its stays. A trip without stops needs only the first one. */
export type WithStays = Pick<TripState, "stays"> & Partial<Pick<TripState, "stops" | "moreStays">>;

export const stayOf = ({ stays, moreStays }: WithStays, key: string): Choice<StayOffer> =>
  key === FIRST_STAY ? stays : (moreStays?.[key] ?? noChoice);

/** The trip as it is for one of its stays, so that every rule about "the stay" works for any of them. */
export const atStay = <Trip extends WithStays>(trip: Trip, key: string): Trip => ({ ...trip, stays: stayOf(trip, key) });

/** The stay whose list waits for a choice. */
export const openStay = (trip: WithStays): string | null =>
  stayKeys(trip).find((key) => stayOf(trip, key).status === "ready" && !selected(stayOf(trip, key))) ?? null;
/** The trip with that list as its stays, for the chat and calls. */
export const atOpenStay = <Trip extends WithStays>(trip: Trip): Trip => atStay(trip, openStay(trip) ?? FIRST_STAY);

/** The place of a stay by name, or null when the trip has only one, so that nothing needs to tell them apart. */
export const stayPlace = ({ details, stops }: Pick<TripState, "details"> & { stops?: Stop[] }, key: string): string | null =>
  stops?.length ? (stops.find((stop) => stayKey(stop) === key)?.destination ?? details.destination) : null;

/** The chosen stays in the order of the trip. */
export const chosenStays = (trip: WithStays & Pick<TripState, "details">): PlacedStay[] =>
  stayKeys(trip).flatMap((key) => {
    const offer = selected(stayOf(trip, key));
    return offer ? [{ key, offer, place: stayPlace(trip, key) }] : [];
  });

/** Whether the trip has a flight and a stay for every place. */
export const isComplete = (trip: WithStays & Pick<TripState, "flights">): boolean =>
  selected(trip.flights) !== null && stayKeys(trip).every((key) => selected(stayOf(trip, key)));
export const isAllHeld = (trip: Pick<TripState, "booking"> & { stops?: Stop[] }): boolean =>
  ["flight", ...stayKeys(trip)].every((key) => isHeld(trip.booking, key));

/** The list the user is being asked to choose from, if any. */
export function openList(trip: WithStays & Pick<TripState, "flights">): "flights" | "stays" | null {
  if (trip.flights.status === "ready" && !selected(trip.flights)) return "flights";
  return openStay(trip) ? "stays" : null;
}

/** The options of a list that are on screen, in their order. */
export const shownFlights = ({ flights, views }: Pick<TripState, "flights" | "views">): FlightOffer[] =>
  arrange("flights", flights.options, views.flights);
export const shownStays = ({ stays, views }: Pick<TripState, "stays" | "views">): StayOffer[] =>
  arrange("stays", stays.options, views.stays);

/** The list that the chat shows, which is what "the second one" is about. */
export const shownList = (
  trip: WithStays & Pick<TripState, "flights" | "comparing" | "alternatives"> & Partial<Pick<TripState, "research" | "details" | "placeQuestion" | "discovery">>,
): "ideas" | "places" | "research" | "dates" | "flights" | "stays" | null =>
  trip.discovery?.status === "ready" ? "ideas" : trip.details && openPlace({ ...trip, details: trip.details })?.options.length ? "places" : trip.research?.status === "ready" ? "research" : (trip.comparing && trip.alternatives.length > 0 ? "dates" : openList(trip));

/** Names what is in that list, so that a choice from an older one is not mixed up. */
export function shownListId(trip: TripState): string | null {
  const list = shownList(trip);
  if (list === "ideas") return trip.discovery!.id;
  if (list === "places") return trip.placeQuestion!.id;
  if (list === "research") return trip.research!.id;
  if (list === "dates") return [trip.option, ...trip.alternatives].map(({ id }) => id).toSorted().join();
  // With everything booked, a number can only be about the things to do.
  if (!list) return foundExperiences(trip)?.searchId ?? null;
  const { sort, only } = trip.views[list];
  // Another order gives the same options other numbers.
  return [(list === "flights" ? trip.flights : atOpenStay(trip).stays).searchId, ...(sort === defaultView.sort ? [] : [sort]), ...only.toSorted()].join();
}

export const placeOf = ({ place, details }: Pick<TripState, "place" | "details">): Place | null =>
  place && place.name === details.destination ? place : null;

export const spotOf = ({ spots }: Pick<TripState, "spots">, name: string | null): Spot | null => spots.find((spot) => spot.name === name) ?? null;

/** The searchable parts of the trip and what each one finds. */
export type Searches = Pick<TripState, "flights" | "transport" | "stays">;

/**
 * The nights that a stay has to cover. The first ones start on the day the chosen
 * flight lands, which is not the day it leaves when it flies overnight. Until one is
 * chosen, the cheapest one counts, because estimates use it too.
 */
export function stayDates({ details, flights, stops = [] }: Pick<TripState, "details" | "flights"> & { stops?: Stop[] }, key = FIRST_STAY) {
  const flight = selected(flights) ?? cheapest(flights.options, ({ price }) => price.amount);
  return plannedNights(flight?.outbound.arriveAt.slice(0, 10) ?? details.departOn, details.returnOn, stops, key);
}

/** All nights of the trip, at every place. */
export function tripNights(trip: Pick<TripState, "details" | "flights">): number | null {
  const dates = stayDates({ details: trip.details, flights: trip.flights });
  return dates && nights(dates);
}

/** The nights that the stays in the list were searched for. The flight can be gone by now, but they stay the same. */
export function searchedStayDates({ stays }: Pick<TripState, "stays">): StayDates | null {
  if (!stays.inputs) return null;
  const [, checkIn, checkOut] = JSON.parse(stays.inputs) as (string | null)[];
  return checkIn && checkOut ? { checkIn, checkOut } : null;
}

/** Everything that a search depends on, as text to compare. `key` names the stay. */
export function searchInputs(part: keyof Searches, { details, flights, stops }: Pick<TripState, "details" | "flights" | "stops">, key = FIRST_STAY): string {
  const { origin, destination, departOn, returnOn, travellers } = details;
  const dates = stayDates({ details, flights, stops }, key);
  const stop = stops.find((candidate) => stayKey(candidate) === key);
  const wishes = [travellers, details.stayType, stop ? stop.area : details.stayArea, details.nightlyBudget];
  const inputs = {
    flights: [origin, destination, departOn, returnOn, travellers],
    transport: [details.transportFrom, origin, selected(flights)?.outbound.from],
    stays: stop
      ? // The first destination says in which country to look first.
        [stop.destination, dates?.checkIn, dates?.checkOut, ...wishes, destination]
      : [destination, dates?.checkIn ?? departOn, dates?.checkOut ?? returnOn, ...wishes],
  };
  return JSON.stringify(inputs[part]);
}

/** Drops results that do not belong to the trip as it is now. */
export function withoutOutdated(trip: TripState): TripState {
  const current = { ...trip };
  // Transport depends on the chosen flight, so the flights come first.
  for (const part of ["flights", "transport", "stays"] as const) {
    // What is booked stays, whatever happened to the trip around it.
    if (trip.booking?.running || isHeld(trip.booking, part === "stays" ? FIRST_STAY : "flight")) continue;
    if (current[part].status !== "idle" && current[part].inputs !== searchInputs(part, current)) {
      current[part] = noChoice;
    }
  }
  // Every stop has a stay here, and nothing else has.
  current.moreStays = Object.fromEntries(
    trip.stops.map((stop) => {
      const key = stayKey(stop);
      const choice = stayOf(trip, key);
      const isKept = trip.booking?.running || isHeld(trip.booking, key) || choice.inputs === searchInputs("stays", current, key);
      return [key, isKept ? choice : noChoice];
    }),
  );
  return current;
}
