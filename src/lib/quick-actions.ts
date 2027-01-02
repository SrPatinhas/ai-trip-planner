import { openList, openPlace, selected, shownList, type Searches, stayOf, type TripState, unclearPlace, type WithStays } from "../agent/state";
import { canShift } from "../agent/date-options";
import { isTripBooked } from "../agent/experiences";
import { stayKeys } from "../domain/stops";
import { missingForFlights, missingForStay } from "../domain/trip";
import { type PlannerTab, stageOf } from "./stage";

/** Something the user can do with one tap instead of typing it. None of them books or approves anything. */
export type QuickAction = { label: string } & (
  | { kind: "say"; text: string }
  | { kind: "search"; part: keyof Searches }
  | { kind: "place"; field: "origin" | "destination"; name: string }
  | { kind: "planner"; tab: PlannerTab }
);

const say = (label: string, text: string): QuickAction => ({ kind: "say", label, text });
const search = (label: string, part: keyof Searches): QuickAction => ({ kind: "search", label, part });

/** What fits the trip right now, three at most. */
export function quickActions(trip: WithStays & Pick<TripState, "details" | "flights" | "booking" | "comparing" | "alternatives"> & Partial<Pick<TripState, "research" | "placeQuestion" | "discovery">>): QuickAction[] {
  const { tab, action } = stageOf(trip);
  // The ideas have their own buttons.
  if (trip.discovery?.status === "ready") return [];
  const status = trip.research?.status;
  if (status === "stopped") return [say("Compare the dates again", "Compare the dates again."), say("Don't compare", "Don't compare the dates.")];
  if (status === "ready") return [say("Close the comparison", "Close the comparison.")];
  // The places are on cards, with a button on each.
  if (openPlace(trip)) return status === "waiting" ? [say("Don't compare dates", "Don't compare the dates.")] : [];
  if (status === "waiting") {
    const open = unclearPlace(trip);
    return [
      ...(open?.choices.map((name): QuickAction => ({ kind: "place", label: name, field: open.field, name })) ?? []),
      say("Don't compare dates", "Don't compare the dates."),
    ];
  }
  const list = openList(trip);
  // A booking that waits for the user comes before anything else. An open list is in the chat itself.
  const later = canShift(trip, 7) ? [say("Try one week later", "Move the trip one week later.")] : [];
  if (shownList(trip) === "dates" && !trip.booking) return later;
  if (action && tab === "overview") {
    // Before anything is booked, every part can still be swapped.
    const swaps = trip.booking ? [] : [say("Find a cheaper flight", "Find a cheaper flight."), say("Change the stay", "Change the stay but keep the flight.")];
    return [{ kind: "planner", label: action, tab }, ...swaps];
  }
  if (trip.booking?.running) return [];
  if (isTripBooked(trip)) {
    return [{ kind: "planner", label: "See the itinerary", tab: "overview" }, { kind: "planner", label: "Find things to do", tab: "experiences" }];
  }
  // Before a list of stays from an earlier search, because nothing goes on without the flights.
  const unclear = unclearPlace(trip);
  if (unclear) return unclear.choices.map((name) => ({ kind: "place", label: name, field: unclear.field, name }));
  if (list === "flights" && trip.alternatives.length === 0) return [search("Search again", list), ...later];
  if (list) return [search("Search again", list)];

  const { details, flights } = trip;
  const missing = missingForFlights(details);
  if (missing === "needsTransport") {
    return [
      say("Yes, I need transport", "Yes, I need transport to the airport."),
      say("No transport", "No, I don't need transport to the airport."),
    ];
  }
  if (missing) return [];
  if (flights.status === "failed") return [search("Search flights again", "flights")];
  // A search starts by itself, unless a restart of the agent cut it off.
  if (flights.status === "idle") return [search("Search flights", "flights")];
  if (!selected(flights)) return [];

  const wish = missingForStay(details);
  if (wish === "stayType") {
    return [say("Hotel", "A hotel, please."), say("Apartment", "An apartment, please."), say("Hostel", "A hostel, please.")];
  }
  if (wish) return [];
  // The first place without a stay is next.
  const next = stayKeys(trip).map((key) => stayOf(trip, key)).find((choice) => !selected(choice));
  if (next?.status === "failed") return [search("Search stays again", "stays")];
  return next?.status === "idle" ? [search("Search stays", "stays")] : [];
}
