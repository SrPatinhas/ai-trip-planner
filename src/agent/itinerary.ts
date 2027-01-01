import { itemKey } from "../domain/booking";
import type { AddedExperience } from "../domain/experiences";
import type { FlightLeg, FlightOffer } from "../domain/flights";
import type { StayOffer } from "../domain/stays";
import { isTripBooked, plannedExperiences, visitsOf } from "./experiences";
import { selected, stayOf, type TripState } from "./state";

/** One line of the plan. `on` is the local date there. */
export type Step = { id: string; on: string } & (
  | { kind: "flight"; leg: FlightLeg; flight: FlightOffer; reference: string | null }
  | { kind: "check-in" | "check-out"; stay: StayOffer; place: string; from: string; to: string; reference: string | null }
  | { kind: "experience"; experience: AddedExperience }
);

export interface Itinerary {
  days: { date: string; steps: Step[] }[];
  /** What the user added without a day. */
  anyDay: AddedExperience[];
}

/** What comes first on a day with several steps. The flight home is always the last one. */
const ORDER = ["flight", "check-out", "check-in", "experience"] as const;

/**
 * The plan day by day, or null until the provider confirmed the flight and every
 * stay. It only shows what was booked: a choice that differs from it is not in it.
 */
export function itineraryOf(trip: TripState): Itinerary | null {
  const flight = selected(trip.flights);
  const visits = visitsOf(trip);
  if (!isTripBooked(trip) || !flight) return null;
  const item = (key: string, offerId: string) => trip.booking!.items.find((one) => itemKey(one) === key && one.offerId === offerId);
  const flown = item("flight", flight.id);
  const stays = visits.map(({ key, place, from, to }) => ({ key, place, from, to, stay: selected(stayOf(trip, key)) }));
  if (!flown || stays.some(({ key, stay }) => !stay || !item(key, stay.id))) return null;

  const added = plannedExperiences(trip);
  const fly = (id: string, leg: FlightLeg): Step => ({ id, kind: "flight", on: leg.departAt.slice(0, 10), leg, flight, reference: flown.reference });
  const between: Step[] = [
    ...stays.flatMap(({ key, place, from, to, stay }): Step[] => {
      const facts = { stay: stay!, place, from, to, reference: item(key, stay!.id)!.reference };
      return [{ id: `${key}-in`, kind: "check-in", on: from, ...facts }, { id: `${key}-out`, kind: "check-out", on: to, ...facts }];
    }),
    ...added.filter(({ visit }) => visit.from === visit.to).map((experience): Step => ({ id: experience.id, kind: "experience", on: experience.visit.from, experience })),
  ].toSorted((a, b) => a.on.localeCompare(b.on) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const steps = [fly("out", flight.outbound), ...between, fly("back", flight.inbound)];

  const dates = [...new Set(steps.map(({ on }) => on))].toSorted();
  return {
    days: dates.map((date) => ({ date, steps: steps.filter(({ on }) => on === date) })),
    anyDay: added.filter(({ visit }) => visit.from !== visit.to),
  };
}
