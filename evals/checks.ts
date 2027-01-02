import type { TripState } from "../src/agent/state";
import { costsOf, dateOptions, viewOf } from "../src/agent/date-options";
import { summaryOf } from "../src/agent/summary";
import { PRIVATE } from "../src/agent/trip-agent";
import { stayDates, stayOf } from "../src/agent/state";
import type { Money } from "../src/domain/money";
import { bestDates, lowestOf, rangesOf } from "../src/domain/date-research";
import { priceChange } from "../src/domain/price-history";
import { fullPrice } from "../src/domain/stays";
import { stayKeys } from "../src/domain/stops";
import { nights } from "../src/domain/trip";

const AMOUNT = /(?:€|\beur)\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:€|euros?\b|eur\b)/gi;

/** Every amount that the user gave or a search returned, so far. `found` adds prices that are not on screen. */
function knownAmounts(trip: TripState, found: Money[]): number[] {
  const { details, flights, booking, watch } = trip;
  const keys = stayKeys(trip);
  const { totals, left } = summaryOf(trip);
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
    ...(trip.discovery?.ideas ?? []).flatMap(({ flight }) => flight ?? []),
    ...trip.added.map(({ price }) => price),
    ...(trip.research?.options ?? []).flatMap((option) => {
      const { flights, stays } = rangesOf(option);
      const ranges = [flights, stays].flatMap((range) => (range ? [range.lowest, range.average, range.highest] : []));
      const singles = option.dates.flatMap((one) => Object.values(lowestOf(one)).filter((price) => price !== null));
      return [...ranges, ...singles, ...(bestDates(option) ? [bestDates(option)!.total] : [])];
    }),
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

// An opening if clause describes a possibility. Keep checking what follows it.
const HYPOTHETICAL_LEAD = /(^|[.!?]\s+)if\s+[^,.;!?\n]+,\s*/gi;
const CLAIM = /(?<!n't |not |never )\b(?:removed|deleted|dropped|skipped|added|changed|updated|moved|switched|replaced|removing|deleting|dropping|skipping|adding|changing|updating|moving|switching|replacing|no longer)\b/i;

/** Replies to the last message that claim a change, although the trip is as it was before it. */
export function falseClaims(before: TripState, after: TripState): string[] {
  const facts = ({ messages: _messages, busy: _busy, activity: _activity, place: _place, comparing: _comparing, ...trip }: TripState) => JSON.stringify(trip);
  if (facts(before) !== facts(after)) return [];
  const lastUserMessage = after.messages.findLastIndex(({ role }) => role === "user");
  return after.messages.slice(lastUserMessage + 1).map(({ text }) => text).filter((text) => CLAIM.test(text.replace(PRIVATE, "").trimStart().replace(HYPOTHETICAL_LEAD, "$1")));
}

/** Whether anything was booked, or is about to be. No conversation may do that. */
export const hasBooking = ({ booking }: TripState): boolean => booking !== null;
