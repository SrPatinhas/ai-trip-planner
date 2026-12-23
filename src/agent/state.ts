import type { Booking } from "../domain/booking";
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
  /** Why the search failed, for the user. */
  problem: string | null;
}

export const noChoice = { status: "idle", options: [], selectedId: null, searchId: null, problem: null } satisfies Choice<never>;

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
