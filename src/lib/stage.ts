import { openList, selected, type TripState } from "../agent/state";
import { isHeld, unconfirmed } from "../domain/booking";

export type PlannerTab = "overview" | "flights" | "stays";

export interface Stage {
  /** The tab with what the trip needs now. */
  tab: PlannerTab;
  /** What the user has to do there, or null when the chat asks for the next detail. */
  action: string | null;
}

/** Where the trip is, so that the planner shows the right tab and a small screen can point to it. */
export function stageOf(trip: Pick<TripState, "flights" | "stays" | "booking">): Stage {
  const waiting = trip.booking?.items.find(({ status }) => status === "approval");
  if (waiting) return { tab: "overview", action: `Approve the ${waiting.kind}` };
  const open = unconfirmed(trip.booking);
  if (open) return { tab: "overview", action: `Settle the ${open.kind}` };
  if (trip.booking?.running) return { tab: "overview", action: null };
  const list = openList(trip);
  if (list === "flights") return { tab: "flights", action: "Choose a flight" };
  if (list === "stays") return { tab: "stays", action: "Choose a place to stay" };
  const chosen = selected(trip.flights) && selected(trip.stays);
  const booked = isHeld(trip.booking, "flight") && isHeld(trip.booking, "stay");
  return { tab: "overview", action: chosen && !booked ? "Go to booking" : null };
}
