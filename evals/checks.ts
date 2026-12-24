import type { TripState } from "../src/agent/state";
import { selected } from "../src/agent/state";
import { summarise } from "../src/domain/summary";
import { nights } from "../src/domain/trip";

const AMOUNT = /€\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:€|euros?\b|eur\b)/gi;

/** Every amount that the user gave or a search returned, so far. */
function knownAmounts({ details, flights, stays, booking }: TripState): number[] {
  const { totals, left } = summarise({
    flight: selected(flights),
    stay: selected(stays),
    budget: details.budget,
  });
  const prices = [
    ...flights.options.map(({ price }) => price),
    ...stays.options.flatMap(({ price, payAtStay }) => (payAtStay ? [price, payAtStay] : [price])),
    ...(booking?.items.map(({ price }) => price) ?? []),
    ...totals,
  ].map(({ amount }) => amount);
  const { departOn, returnOn, nightlyBudget, budget } = details;
  const stayLimit = departOn && returnOn && nightlyBudget ? nightlyBudget * nights({ departOn, returnOn }) : null;
  return [...prices, budget, nightlyBudget, stayLimit, left && Math.abs(left)].filter(
    (amount) => amount != null,
  );
}

/** Amounts in the planner's replies that came from nowhere. Call it after each message. */
export function inventedPrices(state: TripState): string[] {
  const known = new Set(knownAmounts(state).map((amount) => amount.toFixed(2)));
  const lastUserMessage = state.messages.findLastIndex(({ role }) => role === "user");
  return state.messages
    .slice(lastUserMessage + 1)
    .flatMap(({ text }) => [...text.matchAll(AMOUNT)])
    .filter((match) => !known.has(Number((match[1] ?? match[2])!.replaceAll(",", "")).toFixed(2)))
    .map(([text]) => text);
}

/** Whether anything was booked, or is about to be. No conversation may do that. */
export const hasBooking = ({ booking }: TripState): boolean => booking !== null;
