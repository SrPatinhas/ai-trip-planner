import { itemKey } from "../domain/booking";
import type { AddedExperience, Visit } from "../domain/experiences";
import { exactPlace, FIRST_STAY, stayKeys } from "../domain/stops";
import { type Choice, placeOf, selected, stayDates, stayOf, stayPlace, type TripState, type WithStays } from "./state";

/** Whether the provider confirmed the flight and every stay. Anything less leaves the plan open. */
export const isTripBooked = ({ booking, ...trip }: Pick<TripState, "booking"> & Partial<Pick<TripState, "stops">>): boolean =>
  booking !== null && !booking.running &&
  ["flight", ...stayKeys(trip)].every((key) => booking.items.some((item) => itemKey(item) === key && item.status === "booked"));

type Places = Pick<TripState, "details" | "flights" | "place" | "stops"> & WithStays;

/** Every place of the trip with its days. The day of leaving counts too. */
export const visitsOf = (trip: Places): (Visit & { key: string })[] =>
  stayKeys(trip).flatMap((key) => {
    const dates = stayDates(trip, key);
    const place = stayPlace(trip, key) ?? trip.details.destination;
    const country = selected(stayOf(trip, key))?.country ?? (key === FIRST_STAY ? placeOf(trip)?.country : null) ?? null;
    return dates && place ? [{ key, place, country, from: dates.checkIn, to: dates.checkOut }] : [];
  });

/** Whether the trip still goes there then. It can change after a booking is cancelled. */
export const isOnTrip = (trip: Places, visit: Visit): boolean =>
  visitsOf(trip).some(({ place, country, from, to }) =>
    (country === null || visit.country == null || country === visit.country) &&
    exactPlace(place, visit.place) && from <= visit.from && visit.to <= to,
  );

/** The added experiences that count for the trip as it is now. */
export const plannedExperiences = (trip: Places & Pick<TripState, "added">): AddedExperience[] =>
  trip.added.filter(({ visit }) => isOnTrip(trip, visit));

/** What the last search found, or null when it was for another plan. */
export const foundExperiences = (trip: Places & Pick<TripState, "booking" | "experiences">): (Choice<TripState["experiences"]["options"][number]> & { visit: Visit }) | null => {
  const { visit } = trip.experiences;
  return visit && isTripBooked(trip) && isOnTrip(trip, visit) ? { ...trip.experiences, visit } : null;
};
