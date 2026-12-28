import type { FlightOffer } from "../domain/flights";
import { formatDate, formatDuration, formatEuros, formatMoney, formatTime, plural } from "../domain/format";
import { fullPrice, type StayOffer } from "../domain/stays";
import type { TripSummary } from "../domain/summary";
import { nights } from "../domain/trip";

/** Text about options, built from search results only, so every price in it is a found one. */

export function describeFlight({ airline, price, outbound, inbound }: FlightOffer): string {
  const legs = [outbound, inbound].map(
    ({ from, to, departAt, durationMinutes, stops }) =>
      `${from}-${to} at ${formatTime(departAt)}${durationMinutes ? `, ${formatDuration(durationMinutes)}` : ""}, ${stops ? plural(stops, "stop") : "direct"}`,
  );
  return `${airline}, ${formatMoney(price)}, ${legs.join("; ")}`;
}

/** One price to compare. Fees in another currency stay apart, because exchange rates are never guessed. */
export function describeStayPrice(stay: StayOffer): string {
  const { price, payAtStay } = stay;
  if (!payAtStay) return formatMoney(price);
  return payAtStay.currency === price.currency
    ? `${formatMoney(fullPrice(stay))} including ${formatMoney(payAtStay)} paid there`
    : `${formatMoney(price)} plus ${formatMoney(payAtStay)} paid there`;
}

/** What the user approves for a flight. Times are local to each airport. */
export const flightFacts = ({ outbound, inbound }: FlightOffer): string[] =>
  [outbound, inbound].map(({ from, to, departAt, arriveAt, stops }) => {
    const [left, landed] = [departAt.slice(0, 10), arriveAt.slice(0, 10)];
    const arrival = landed === left ? formatTime(arriveAt) : `${formatDate(landed)}, ${formatTime(arriveAt)}`;
    return `${formatDate(left)}, ${formatTime(departAt)} from ${from}, to ${to} at ${arrival}, ${stops ? plural(stops, "stop") : "direct"}`;
  });

/** What the user approves for a stay. */
export const stayFacts = ({ room, refundable }: StayOffer, dates: { checkIn: string; checkOut: string }): string[] => [
  `${formatDate(dates.checkIn)} to ${formatDate(dates.checkOut)}, ${plural(nights(dates), "night")}`,
  room,
  refundable ? "Refundable" : "Not refundable",
];

export function describeStay(stay: StayOffer): string {
  const { name, rating, room, refundable } = stay;
  const parts = [name, describeStayPrice(stay), room, rating && `rated ${rating}`];
  return [...parts, refundable ? "refundable" : "not refundable"].filter(Boolean).join(", ");
}

export const SEARCH_AGAIN = "Search for flights again to get a current one.";

export function describeSummary({ totals, left, expired }: TripSummary): string {
  const total = totals.map(formatMoney).join(" plus ");
  if (expired) return `Your trip came to ${total}, but the flight's price has expired. ${SEARCH_AGAIN}`;
  if (left === null) return `Your trip comes to ${total}.`;
  if (left < 0) return `Your trip comes to ${total}, which is ${formatEuros(-left)} over your budget.`;
  return `Your trip comes to ${total}, with ${formatEuros(left)} left from your budget.`;
}
