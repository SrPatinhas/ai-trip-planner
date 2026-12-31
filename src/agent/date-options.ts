import { fullPrice, type StayOffer } from "../domain/stays";
import type { FlightOffer } from "../domain/flights";
import { formatDateRange, formatMoney } from "../domain/format";
import { heldItems } from "../domain/booking";
import { addUp, cheapest, type Money } from "../domain/money";
import { addDays } from "../domain/trip";
import { type Choice, type DateOption, selected, type TripState, withoutOutdated } from "./state";

export const MAX_DATE_OPTIONS = 4;
const LETTERS = ["A", "B", "C", "D"].slice(0, MAX_DATE_OPTIONS);
const MAX_SHIFT_DAYS = 366;

/** A request about the dates, from the page, the LLM or the demo's stand-in. Nothing in it is trusted yet. */
export type DateRequest =
  | { action: "add"; departOn: string; returnOn: string }
  /** The trip's own dates, moved by this many days, as another option. */
  | { action: "shift"; days: number }
  | { action: "choose"; letter: string };

type Trip = Pick<TripState, "option" | "alternatives" | "details" | "flights" | "transport" | "stays" | "moreStays">;

const own = ({ option, details: { departOn, returnOn }, flights, transport, stays, moreStays }: Trip): DateOption => ({
  ...option,
  departOn,
  returnOn,
  flights,
  transport,
  stays,
  moreStays,
});

/** All date options in the order of their letters, with the trip's own one among them. */
export const dateOptions = (trip: Trip): DateOption[] =>
  [own(trip), ...trip.alternatives].toSorted((a, b) => a.letter.localeCompare(b.letter));

/** The trip as it would be with this option, so that every rule about a trip works for any option. */
export function viewOf(trip: TripState, id: string): TripState {
  const option = trip.alternatives.find((candidate) => candidate.id === id);
  if (!option) return trip;
  const { departOn, returnOn, flights, transport, stays, moreStays = {} } = option;
  return { ...trip, details: { ...trip.details, departOn, returnOn }, flights, transport, stays, moreStays };
}

/** What changes when this option becomes the trip's own. The other one is kept, with its choices. */
export function swapped(trip: TripState, { id, letter, departOn, returnOn, moreStays = {}, ...parts }: DateOption) {
  const before = own(trip);
  const others = trip.alternatives.filter((option) => option.id !== id);
  return {
    option: { id, letter },
    details: { ...trip.details, departOn, returnOn },
    ...parts,
    moreStays,
    // Without dates it is no option any more.
    alternatives: before.departOn && before.returnOn ? [...others, before] : others,
  };
}

/** Drops what was found for the other options when the trip around them changed. The dates stay. */
export function withFreshAlternatives(trip: TripState): TripState {
  const alternatives = trip.alternatives.map((option): DateOption => {
    // Only the trip's own option can have bookings.
    const { flights, transport, stays, moreStays } = withoutOutdated({ ...viewOf(trip, option.id), booking: null });
    return { ...option, flights, transport, stays, moreStays };
  });
  return { ...trip, alternatives };
}

export const freeLetter = (trip: Trip): string | undefined =>
  LETTERS.find((letter) => letter !== trip.option.letter && !trip.alternatives.some((option) => option.letter === letter));

/** Moves a date by whole days, or returns null when that makes no sense. */
export function moveDate(isoDate: string, days: number): string | null {
  if (!Number.isInteger(days) || days === 0 || Math.abs(days) > MAX_SHIFT_DAYS) return null;
  return addDays(isoDate, days);
}

/** Once something is booked, or may be, the other dates can only be looked at. */
export const datesLocked = ({ booking }: Pick<TripState, "booking">): boolean =>
  Boolean(booking?.running || heldItems(booking).length);

/** Whether the trip's dates, moved by this many days, can become another option. */
export function canShift(trip: Pick<TripState, "details" | "alternatives" | "booking">, days: number): boolean {
  const { details, alternatives } = trip;
  if (!details.departOn || !details.returnOn || datesLocked(trip) || alternatives.length >= MAX_DATE_OPTIONS - 1) return false;
  const [departOn, returnOn] = [moveDate(details.departOn, days), moveDate(details.returnOn, days)];
  return !alternatives.some((option) => option.departOn === departOn && option.returnOn === returnOn);
}

export interface Costs {
  /** The chosen flight, or the cheapest one. */
  flight: FlightOffer | null;
  /** One for each place, chosen or the cheapest. Null while one is missing. */
  stays: StayOffer[] | null;
  /** One total per currency, or null while a part is missing. */
  totals: Money[] | null;
  /** Whether the user chose all of them, so that the total is no estimate. */
  chosen: boolean;
  /** True when the flight's price no longer holds. */
  expired: boolean;
}

type Priced = Pick<DateOption, "flights" | "stays" | "moreStays">;
/** The choice of a stay at every place. */
export const staysOf = ({ stays, moreStays }: Priced): Choice<StayOffer>[] => [stays, ...Object.values(moreStays ?? {})];

/** What an option costs with what was chosen, or else with the cheapest that was found. */
export function costsOf(option: Priced, now = Date.now()): Costs {
  const { flights } = option;
  const ownFlight = selected(flights);
  const flight = ownFlight ?? cheapest(flights.options, ({ price }) => price.amount);
  const all = staysOf(option);
  const found = all.flatMap((choice) => selected(choice) ?? cheapest(choice.options, (offer) => fullPrice(offer).amount) ?? []);
  const stays = found.length === all.length ? found : null;
  return {
    flight,
    stays,
    totals: flight && stays ? addUp([flight.price, ...stays.flatMap(({ price, payAtStay }) => (payAtStay ? [price, payAtStay] : [price]))]) : null,
    chosen: Boolean(ownFlight) && all.every((choice) => selected(choice)),
    expired: flight !== null && Date.parse(flight.expiresAt) <= now,
  };
}

/** Whether another search can find a price that is missing or has expired. A stay needs the user's wishes first. */
export function canPrice(option: Priced, hasWishes: boolean, now = Date.now()): boolean {
  const { flights } = option;
  const stays = staysOf(option);
  if ([flights, ...stays].some(({ status }) => status === "searching")) return false;
  return flights.status !== "ready" || costsOf(option, now).expired || (hasWishes && stays.some(({ status }) => status !== "ready"));
}

/** The option with the lowest total, when at least two can be compared and one is really lower. */
export function lowest(options: DateOption[], now = Date.now()): string | null {
  const known = options.flatMap((option) => {
    const { totals, expired } = costsOf(option, now);
    return totals?.length === 1 && !expired ? [{ id: option.id, ...totals[0]! }] : [];
  });
  // A missing price could be lower than all others.
  if (known.length < 2 || known.length < options.length || new Set(known.map(({ currency }) => currency)).size > 1) return null;
  const [first, second] = known.toSorted((a, b) => a.amount - b.amount);
  return first!.amount < second!.amount ? first!.id : null;
}

export const optionDates = ({ departOn, returnOn }: Pick<DateOption, "departOn" | "returnOn">): string =>
  departOn && returnOn ? formatDateRange(departOn, returnOn) : "no dates yet";

/** The prices of an option in words, from search results only. */
export function describeCosts(option: DateOption): string {
  const { flights } = option;
  const stays = staysOf(option);
  const { flight, totals, chosen, expired } = costsOf(option);
  if (flights.status === "failed") return flights.problem!;
  if (!flight) return "I haven't looked up its prices yet.";
  if (expired) return "Its prices have expired.";
  if (totals) {
    const total = totals.map(formatMoney).join(" plus ");
    if (chosen) return `Your choices come to ${total}.`;
    return selected(flights) || stays.some((choice) => selected(choice)) ? `With your choice so far, it comes to about ${total}.` : `The cheapest flight and ${stays.length > 1 ? "stays" : "stay"} come to ${total}.`;
  }
  const from = `Flights start at ${formatMoney(flight.price)}.`;
  const failed = stays.find(({ status }) => status === "failed");
  return failed ? `${from} ${failed.problem}` : from;
}
