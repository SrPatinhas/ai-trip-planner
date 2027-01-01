import type { Condition, FlightLeg, FlightOffer } from "./flights";
import { type Money, samePrice } from "./money";
import type { StayOffer } from "./stays";

/** A price that a provider really gave, and when a search last had it. It is no longer on offer. */
export interface EarlierPrice {
  price: Money;
  /** In UTC, or null when the price changed while booking. */
  at: string | null;
}

/** How many earlier prices an option shows. */
export const MAX_EARLIER = 3;

/** A fee that is allowed but not stated could be another one the next time. */
const isStated = (condition: Condition | null | undefined): condition is Condition =>
  condition != null && (!condition.allowed || condition.fee !== null);

const legKey = ({ from, to, departAt, arriveAt, stops }: FlightLeg) => [from, to, departAt, arriveAt, stops];

/**
 * Names a flight across searches, because offers get new IDs each time. Two
 * prices are only compared when everything that decides them is the same, so it
 * is null when the airline leaves one of those things out.
 */
export function flightQuoteKey({ airline, outbound, inbound, terms, price }: FlightOffer, travellers: number): string | null {
  if (!terms?.bags || !isStated(terms.refund) || !isStated(terms.change)) return null;
  const { bags, refund, change } = terms;
  return JSON.stringify(["flight", airline, legKey(outbound), legKey(inbound), travellers, price.currency, bags.cabin, bags.checked, ...[refund, change].map(({ allowed, fee }) => [allowed, fee?.amount, fee?.currency])]);
}

/** The same for a room. The number of travellers decides how many rooms there are. */
export function stayQuoteKey(
  { name, address, country, room, price, payAtStay, refundable, feeFrom, breakfast }: StayOffer,
  { checkIn, checkOut, travellers }: { checkIn: string; checkOut: string; travellers: number },
): string | null {
  if (!address || breakfast === undefined || (refundable && !feeFrom)) return null;
  return JSON.stringify(["stay", name, address, country ?? null, room, checkIn, checkOut, travellers, price.currency, payAtStay?.amount, payAtStay?.currency, refundable, feeFrom, breakfast]);
}

export interface PriceChange {
  previous: EarlierPrice;
  /** Always positive. `isLower` says in which direction. */
  difference: Money;
  isLower: boolean;
}

/** The step from the last other price to this one, or null when there is none to compare with. */
export function priceChange({ price, earlier }: { price: Money; earlier?: EarlierPrice[] }): PriceChange | null {
  const [previous] = earlier ?? [];
  if (!previous || previous.price.currency !== price.currency || samePrice(previous.price, price)) return null;
  const difference = Math.round((price.amount - previous.price.amount) * 100) / 100;
  return { previous, difference: { amount: Math.abs(difference), currency: price.currency }, isLower: difference < 0 };
}
