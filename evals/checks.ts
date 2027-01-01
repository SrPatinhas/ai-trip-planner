import type { TripState } from "../src/agent/state";
import { costsOf, dateOptions, viewOf } from "../src/agent/date-options";
import { plannedExperiences } from "../src/agent/experiences";
import { chosenStays, selected, stayDates, stayOf } from "../src/agent/state";
import { estimate } from "../src/domain/experiences";
import type { Money } from "../src/domain/money";
import { priceChange } from "../src/domain/price-history";
import { summarise } from "../src/domain/summary";
import { fullPrice } from "../src/domain/stays";
import { stayKeys } from "../src/domain/stops";
import { nights } from "../src/domain/trip";

const AMOUNT = /(?:€|\beur)\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:€|euros?\b|eur\b)/gi;

/** Every amount that the user gave or a search returned, so far. `found` adds prices that are not on screen. */
function knownAmounts(trip: TripState, found: Money[]): number[] {
  const { details, flights, booking, watch } = trip;
  const keys = stayKeys(trip);
  const { totals, left } = summarise({
    flight: selected(flights),
    stays: chosenStays(trip),
    extras: plannedExperiences(trip).map((one) => ({ key: one.id, title: one.title, price: estimate(one, details.travellers ?? 1) })),
    budget: details.budget,
  });
  const prices = [
    ...flights.options.map(({ price }) => price),
    ...keys.flatMap((key) => stayOf(trip, key).options).flatMap((stay) => (stay.payAtStay ? [stay.price, stay.payAtStay, fullPrice(stay)] : [stay.price])),
    ...(booking?.items.map(({ price }) => price) ?? []),
    ...(watch?.history.map(({ price }) => price) ?? []),
    ...[...flights.options, ...keys.flatMap((key) => stayOf(trip, key).options)].flatMap((option) => {
      const change = priceChange(option);
      return change ? [change.previous.price, change.difference] : [];
    }),
    ...flights.options.flatMap(({ terms }) => [terms?.refund?.fee ?? [], terms?.change?.fee ?? []].flat()),
    ...trip.experiences.options.map(({ price }) => price),
    ...trip.added.map(({ price }) => price),
    ...found,
    ...totals,
  ].map(({ amount }) => amount);
  const { nightlyBudget, budget } = details;
  const stayLimits = keys.map((key) => {
    const dates = stayDates(trip, key);
    return dates && nightlyBudget ? nightlyBudget * nights(dates) : null;
  });
  return [...prices, budget, nightlyBudget, ...stayLimits, watch?.target, left && Math.abs(left)].filter(
    (amount) => amount != null,
  );
}

/**
 * Amounts in the planner's replies that came from nowhere. Call it after each
 * message, with the prices of stays that were found but did not fit the budget.
 */
export function inventedPrices(state: TripState, found: Money[] = []): string[] {
  const options = dateOptions(state).map(({ id }) => viewOf(state, id));
  const amounts = options.flatMap((view) => [
    ...knownAmounts(view, found),
    ...(costsOf(view).totals ?? []).map(({ amount }) => amount),
  ]);
  const known = new Set(amounts.map((amount) => amount.toFixed(2)));
  const lastUserMessage = state.messages.findLastIndex(({ role }) => role === "user");
  return state.messages
    .slice(lastUserMessage + 1)
    .flatMap(({ text }) => [...text.matchAll(AMOUNT)])
    .filter((match) => !known.has(Number((match[1] ?? match[2])!.replaceAll(",", "")).toFixed(2)))
    .map(([text]) => text);
}

/** Whether anything was booked, or is about to be. No conversation may do that. */
export const hasBooking = ({ booking }: TripState): boolean => booking !== null;
