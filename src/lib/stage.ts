import { isAllHeld, isComplete, openList, type TripState, type WithStays } from "../agent/state";
import { itemName, unconfirmed } from "../domain/booking";

export type PlannerTab = "overview" | "map" | "flights" | "stays" | "experiences";

export interface Stage {
  /** The tab with what the trip needs now. */
  tab: PlannerTab;
  /** What the user has to do there, or null when the chat asks for the next detail. */
  action: string | null;
}

/** Where the trip is, so that the planner shows the right tab and a small screen can point to it. */
export function stageOf(trip: WithStays & Pick<TripState, "flights" | "booking">): Stage {
  const waiting = trip.booking?.items.find(({ status }) => status === "approval");
  if (waiting) return { tab: "overview", action: `Approve the ${itemName(waiting)}` };
  const open = unconfirmed(trip.booking);
  if (open) return { tab: "overview", action: `Settle the ${itemName(open)}` };
  if (trip.booking?.running) return { tab: "overview", action: null };
  const list = openList(trip);
  if (list === "flights") return { tab: "flights", action: "Choose a flight" };
  if (list === "stays") return { tab: "stays", action: "Choose a place to stay" };
  return { tab: "overview", action: isComplete(trip) && !isAllHeld(trip) ? "Go to booking" : null };
}
