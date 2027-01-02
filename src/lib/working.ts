import type { DateOption, TripState } from "../agent/state";
import { itemName } from "../domain/booking";

const isSearching = ({ status }: { status: string }) => status === "searching";
const searchesStays = ({ stays, moreStays }: Pick<DateOption, "stays" | "moreStays">) => [stays, ...Object.values(moreStays ?? {})].some(isSearching);

const DISCOVERING = { web: "Searching the web…", ideas: "Choosing ideas…", checks: "Checking weather and flights…" } as const;

/** What the planner is doing now, in a few words, or null when it waits for the user. */
export function workingOn(trip: TripState): string | null {
  const item = trip.booking?.running && trip.booking.items.find(({ status }) => status === "checking" || status === "booking");
  if (item) return item.status === "checking" ? `Checking the price of the ${itemName(item)}…` : `Booking the ${itemName(item)} (test)…`;
  if (!trip.busy) return null;
  if (trip.research?.status === "searching") return "Comparing dates…";
  if (trip.discovery?.status === "searching") return DISCOVERING[trip.discovery.step];
  if (isSearching(trip.flights)) return "Searching flights…";
  if (searchesStays(trip)) return "Searching places to stay…";
  if (isSearching(trip.transport)) return "Looking up airport transport…";
  if (isSearching(trip.experiences)) return "Looking for things to do…";
  const other = trip.alternatives.find((option) => isSearching(option.flights) || searchesStays(option));
  if (other) return `Searching ${isSearching(other.flights) ? "flights" : "places to stay"} for option ${other.letter}…`;
  return "Thinking…";
}
