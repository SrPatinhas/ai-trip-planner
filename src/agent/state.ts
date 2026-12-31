import { type Booking, isHeld } from "../domain/booking";
import type { FlightOffer } from "../domain/flights";
import { arrange, defaultView, type ListName, type ListView } from "../domain/list-view";
import { cheapest } from "../domain/money";
import type { Place } from "../domain/place";
import type { StayOffer } from "../domain/stays";
import type { TransportLink } from "../domain/transport";
import type { PriceWatch } from "../domain/watch";
import { emptyDetails, type TripDetails } from "../domain/trip";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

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
  /** What is known about the destination. It can be about an earlier one while the lookup runs, so use `placeOf`. */
  place: Place | null;
  /** The date option that the trip uses now. Its dates and searches are the ones below. */
  option: Pick<DateOption, "id" | "letter">;
  /** The other date options. Choosing one swaps it with the trip's own. */
  alternatives: DateOption[];
  /** True while the chat shows the date options to choose from. */
  comparing: boolean;
  /** How each list is sorted and filtered. It is kept here, so that a number means the same in the chat, in a call and on the page. */
  views: Record<ListName, ListView>;
  details: TripDetails;
  flights: Choice<FlightOffer>;
  /** Links only, so nothing is ever selected here. */
  transport: Choice<TransportLink>;
  stays: Choice<StayOffer>;
  /** The latest booking run, or null before the first one. */
  booking: Booking | null;
  watch: PriceWatch | null;
  /** The browser's time zone, such as "Europe/Lisbon". */
  timeZone: string;
  /** True when the browser could not save its ID, so that a refresh loses this trip. Null until it says so. */
  temporary: boolean | null;
}

/** The type of the message that tells browsers that nothing of the trip is left on the server. */
export const TRIP_DELETED = "trip-deleted";

export const MAX_MESSAGES = 100;
export const MAX_MESSAGE_LENGTH = 1000;

export const initialTripState: TripState = {
  version: 1,
  tripId: "",
  demo: false,
  busy: false,
  cleared: false,
  messages: [
    {
      id: "welcome",
      role: "assistant",
      text: "Tell me about your trip: where you're going, from where, when, how many of you and your budget. I'll ask for anything that's missing.",
    },
  ],
  place: null,
  option: { id: "first", letter: "A" },
  alternatives: [],
  comparing: false,
  views: { flights: defaultView, stays: defaultView },
  details: emptyDetails,
  flights: noChoice,
  transport: noChoice,
  stays: noChoice,
  booking: null,
  watch: null,
  timeZone: "UTC",
  temporary: null,
};

export const selected = <Option extends { id: string }>(choice: Choice<Option>): Option | null =>
  choice.options.find(({ id }) => id === choice.selectedId) ?? null;

/** The list the user is being asked to choose from, if any. */
export function openList(trip: Pick<TripState, "flights" | "stays">): "flights" | "stays" | null {
  const isOpen = (part: "flights" | "stays") =>
    trip[part].status === "ready" && !selected<{ id: string }>(trip[part]);
  if (isOpen("flights")) return "flights";
  return isOpen("stays") ? "stays" : null;
}

/** The options of a list that are on screen, in their order. */
export const shownFlights = ({ flights, views }: Pick<TripState, "flights" | "views">): FlightOffer[] =>
  arrange("flights", flights.options, views.flights);
export const shownStays = ({ stays, views }: Pick<TripState, "stays" | "views">): StayOffer[] =>
  arrange("stays", stays.options, views.stays);

/** The list that the chat shows, which is what "the second one" is about. */
export const shownList = (
  trip: Pick<TripState, "flights" | "stays" | "comparing" | "alternatives">,
): "dates" | "flights" | "stays" | null => (trip.comparing && trip.alternatives.length > 0 ? "dates" : openList(trip));

/** Names what is in that list, so that a choice from an older one is not mixed up. */
export function shownListId(trip: Pick<TripState, "flights" | "stays" | "comparing" | "alternatives" | "option" | "views">): string | null {
  const list = shownList(trip);
  if (list === "dates") return [trip.option, ...trip.alternatives].map(({ id }) => id).toSorted().join();
  if (!list) return null;
  const { sort, only } = trip.views[list];
  // Another order gives the same options other numbers.
  return [trip[list].searchId, ...(sort === defaultView.sort ? [] : [sort]), ...only.toSorted()].join();
}

export const placeOf = ({ place, details }: Pick<TripState, "place" | "details">): Place | null =>
  place && place.name === details.destination ? place : null;

/** The searchable parts of the trip and what each one finds. */
export type Searches = Pick<TripState, "flights" | "transport" | "stays">;

/**
 * The nights that a stay has to cover. They start on the day the chosen flight
 * lands, which is not the day it leaves when it flies overnight. Until one is
 * chosen, the cheapest one counts, because estimates use it too.
 */
export function stayDates({ details, flights }: Pick<TripState, "details" | "flights">) {
  const flight = selected(flights) ?? cheapest(flights.options, ({ price }) => price.amount);
  const checkIn = flight?.outbound.arriveAt.slice(0, 10) ?? details.departOn;
  return checkIn && details.returnOn ? { checkIn, checkOut: details.returnOn } : null;
}

/** The nights that the stays in the list were searched for. The flight can be gone by now, but they stay the same. */
export function searchedStayDates({ stays, details }: Pick<TripState, "stays" | "details">) {
  if (!stays.inputs) return null;
  const [, checkIn] = JSON.parse(stays.inputs) as (string | null)[];
  return checkIn && details.returnOn ? { checkIn, checkOut: details.returnOn } : null;
}

/** Everything that a search depends on, as text to compare. */
export function searchInputs(part: keyof Searches, { details, flights }: TripState): string {
  const { origin, destination, departOn, returnOn, travellers } = details;
  const inputs = {
    flights: [origin, destination, departOn, returnOn, travellers],
    transport: [details.transportFrom, origin, selected(flights)?.outbound.from],
    stays: [destination, stayDates({ details, flights })?.checkIn ?? departOn, returnOn, travellers, details.stayType, details.stayArea, details.nightlyBudget],
  };
  return JSON.stringify(inputs[part]);
}

/** Drops results that do not belong to the trip as it is now. */
export function withoutOutdated(trip: TripState): TripState {
  const current = { ...trip };
  // Transport depends on the chosen flight, so the flights come first.
  for (const part of ["flights", "transport", "stays"] as const) {
    // What is booked stays, whatever happened to the trip around it.
    const kind = part === "stays" ? "stay" : "flight";
    if (trip.booking?.running || isHeld(trip.booking, kind)) continue;
    if (current[part].status !== "idle" && current[part].inputs !== searchInputs(part, current)) {
      current[part] = noChoice;
    }
  }
  return current;
}
