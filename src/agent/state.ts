import { emptyDetails, type TripDetails } from "../domain/trip";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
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
  details: TripDetails;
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
};
