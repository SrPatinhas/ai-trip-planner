import type { Condition, FlightOffer } from "../domain/flights";
import { formatDate, formatDuration, formatEuros, formatMoney, formatTime, plural } from "../domain/format";
import { fullPrice, type StayOffer } from "../domain/stays";
import type { Money } from "../domain/money";
import { type EarlierPrice, priceChange } from "../domain/price-history";
import type { TripSummary } from "../domain/summary";
import { nights } from "../domain/trip";

/** Text about options, built from search results only, so every price in it is a found one. */

export function describeFlight(flight: FlightOffer): string {
  const { airline, price, outbound, inbound } = flight;
  const legs = [outbound, inbound].map(
    ({ from, to, departAt, durationMinutes, stops }) =>
      `${from}-${to} at ${formatTime(departAt)}${durationMinutes ? `, ${formatDuration(durationMinutes)}` : ""}, ${stops ? plural(stops, "stop") : "direct"}`,
  );
  return `${airline}, ${formatMoney(price)}, ${legs.join("; ")}. ${flightTermsSaid(flight)}${changeSaid(flight)}`;
}

/** ". The price was €120.00 before, so it is €20.00 lower now", or nothing when the price did not change. */
function changeSaid(offer: { price: Money; earlier?: EarlierPrice[] }): string {
  const change = priceChange(offer);
  if (!change) return "";
  return `. The price was ${formatMoney(change.previous.price)} before, so it is ${formatMoney(change.difference)} ${change.isLower ? "lower" : "higher"} now`;
}

/** One price to compare. Fees in another currency stay apart, because exchange rates are never guessed. */
export function describeStayPrice(stay: StayOffer): string {
  const { price, payAtStay } = stay;
  if (!payAtStay) return formatMoney(price);
  return payAtStay.currency === price.currency
    ? `${formatMoney(fullPrice(stay))} including ${formatMoney(payAtStay)} paid there`
    : `${formatMoney(price)} plus ${formatMoney(payAtStay)} paid there`;
}

const conditionSaid = (condition: Condition | null | undefined, what: string): string => {
  if (!condition) return `${what} not stated`;
  if (!condition.allowed) return `No ${what.toLowerCase()}`;
  if (!condition.fee) return `${what} allowed, fee not stated`;
  return condition.fee.amount === 0 ? `Free ${what.toLowerCase()}` : `${what} for ${formatMoney(condition.fee)}`;
};

/** What a fare includes, in the airline's terms. What it doesn't state is said too, and never filled in. */
export function flightTerms({ terms }: FlightOffer): { bags: string; changes: string; refunds: string } {
  const { cabin = 0, checked = 0 } = terms?.bags ?? {};
  const bags = [cabin && plural(cabin, "cabin bag"), checked && plural(checked, "checked bag")].filter(Boolean);
  return {
    bags: bags.length ? `${bags.join(" and ")} each` : "Bags not stated",
    changes: conditionSaid(terms?.change, "Changes"),
    refunds: conditionSaid(terms?.refund, "Refunds"),
  };
}

/** The same in one line. The provider states changes and refunds before departure only. */
export function flightTermsSaid(flight: FlightOffer): string {
  const { bags, changes, refunds } = flightTerms(flight);
  const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
  return `${bags} · Before departure: ${lower(changes)}, ${lower(refunds)}`;
}

/** When a stay can be cancelled for free. The provider gives the moment in GMT. */
export function cancelTerms({ refundable, feeFrom }: StayOffer): string {
  if (!refundable) return "Not refundable";
  return feeFrom ? `Free to cancel until ${formatDate(feeFrom.slice(0, 10))}, ${formatTime(feeFrom)} GMT` : "Refundable, terms not stated";
}

/** What a trip with several places doesn't include. */
export const stopsNote = (first: string): string =>
  `Flights go to ${first} and back from there. Travel between the places is not included.`;

/** What the user approves for a flight. Times are local to each airport. */
export const flightFacts = ({ outbound, inbound }: FlightOffer): string[] =>
  [outbound, inbound].map(({ from, to, departAt, arriveAt, stops }) => {
    const [left, landed] = [departAt.slice(0, 10), arriveAt.slice(0, 10)];
    const arrival = landed === left ? formatTime(arriveAt) : `${formatDate(landed)}, ${formatTime(arriveAt)}`;
    return `${formatDate(left)}, ${formatTime(departAt)} from ${from}, to ${to} at ${arrival}, ${stops ? plural(stops, "stop") : "direct"}`;
  });

/** What the user approves for a stay. */
export const stayFacts = ({ room }: StayOffer, dates: { checkIn: string; checkOut: string }): string[] => [
  `${formatDate(dates.checkIn)} to ${formatDate(dates.checkOut)}, ${plural(nights(dates), "night")}`,
  room,
];

export function describeStay(stay: StayOffer): string {
  const { name, rating, room } = stay;
  const parts = [name, describeStayPrice(stay), room, rating && `rated ${rating}`];
  return `${[...parts, cancelTerms(stay)].filter(Boolean).join(", ")}${changeSaid(stay)}`;
}

export const SEARCH_AGAIN = "Search for flights again to get a current one.";
export const EXPIRED_FLIGHT_PRICE = `The flight's price has expired. ${SEARCH_AGAIN}`;

export function describeSummary({ totals, left, expired, extras }: TripSummary): string {
  const total = `${extras.length > 0 ? "about " : ""}${totals.map(formatMoney).join(" plus ")}`;
  if (expired) return `Your trip came to ${total}, but the flight's price has expired. ${SEARCH_AGAIN}`;
  if (left === null) return `Your trip comes to ${total}.`;
  if (left < 0) return `Your trip comes to ${total}, which is ${formatEuros(-left)} over your budget.`;
  return `Your trip comes to ${total}, with ${formatEuros(left)} left from your budget.`;
}
