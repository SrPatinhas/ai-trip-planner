import { isHeld } from "../domain/booking";
import { estimate } from "../domain/experiences";
import { summarise, type TripSummary } from "../domain/summary";
import { plannedExperiences } from "./experiences";
import { chosenStays, selected, type TripState } from "./state";

/** What the trip costs, for the page, the chat and the printed summary alike. */
export const summaryOf = (trip: TripState): TripSummary =>
  summarise({
    flight: selected(trip.flights),
    stays: chosenStays(trip),
    extras: plannedExperiences(trip).map((one) => ({ key: one.id, title: one.title, price: estimate(one, trip.details.travellers ?? 1) })),
    budget: trip.details.budget,
    settled: trip.booking?.running || isHeld(trip.booking, "flight"),
  });
