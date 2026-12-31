import { type BookingItem, isHeld, itemKey } from "../domain/booking";
import { samePrice } from "../domain/money";
import { stayKeys } from "../domain/stops";
import { summarise } from "../domain/summary";
import { cancelTerms, flightFacts, flightTermsSaid, stayFacts } from "./replies";
import { atStay, chosenStays, searchedStayDates, selected, stayDates, type TripState } from "./state";

const newItem = {
  previousPrice: null,
  status: "waiting",
  approvalId: null,
  providerId: null,
  reference: null,
  problem: null,
} as const;

/** What the next booking asks approval for. The page shows the same items first, so that nothing differs. */
export function itemsToBook(trip: TripState): BookingItem[] {
  const flight = selected(trip.flights);
  const stays = chosenStays(trip);
  const { items } = summarise({ flight, stays, budget: null });
  return items
    .filter(({ key }) => !isHeld(trip.booking, key))
    .map(({ key, kind, title, price, payAtStay }) => {
      const stay = stays.find((candidate) => candidate.key === key);
      if (stay) {
        const facts = stayFacts(stay.offer, searchedStayDates(atStay(trip, key)) ?? stayDates(trip, key)!);
        return { ...newItem, key, kind, place: stay.place, title, facts, terms: cancelTerms(stay.offer), payAtStay, offerId: stay.offer.id, price };
      }
      return { ...newItem, key, kind, title, facts: flightFacts(flight!), terms: flightTermsSaid(flight!), payAtStay, offerId: flight!.id, price };
    });
}

/** Whether the last attempt shows the same offer and terms as the current choice. */
function sameReview(a: BookingItem, b: BookingItem): boolean {
  return a.offerId === b.offerId && a.title === b.title &&
    (a.place ?? null) === (b.place ?? null) && a.terms === b.terms &&
    samePrice(a.price, b.price) &&
    (a.payAtStay && b.payAtStay ? samePrice(a.payAtStay, b.payAtStay) : !a.payAtStay && !b.payAtStay) &&
    a.facts?.length === b.facts?.length && (a.facts?.every((fact, index) => fact === b.facts?.[index]) ?? true);
}

/** One item for each part of the trip: what is booked or was tried, or else what is chosen now. */
export function reviewItems(trip: TripState): { item: BookingItem; isDraft: boolean }[] {
  const items = trip.booking?.items ?? [];
  const tried = (item: BookingItem) => ({ item, isDraft: false });
  if (trip.booking?.running) return items.map(tried);
  const drafts = itemsToBook(trip);
  const keys = ["flight", ...stayKeys(trip)];
  const parts = keys.flatMap((key) => {
    const old = items.find((item) => itemKey(item) === key);
    const draft = drafts.find((item) => itemKey(item) === key);
    // The result of the last try stays on screen until something else is chosen.
    if (!draft || (old && sameReview(old, draft))) return old ? [tried(old)] : [];
    return [{ item: draft, isDraft: true }];
  });
  // A place that has left the trip can still have a booking to look at.
  return [...parts, ...items.filter((item) => !keys.includes(itemKey(item))).map(tried)];
}
