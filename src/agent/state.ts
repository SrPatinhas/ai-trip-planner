import { type Booking, isHeld } from "../domain/booking";
import type { FlightOffer } from "../domain/flights";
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

/** The searchable parts of the trip and what each one finds. */
export type Searches = Pick<TripState, "flights" | "transport" | "stays">;

/**
 * The nights that a stay has to cover. They start on the day the chosen flight
 * lands, which is not the day it leaves when it flies overnight.
 */
export function stayDates({ details, flights }: Pick<TripState, "details" | "flights">) {
  const checkIn = selected(flights)?.outbound.arriveAt.slice(0, 10) ?? details.departOn;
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
