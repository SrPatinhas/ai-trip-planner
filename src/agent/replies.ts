import type { FlightOffer } from "../domain/flights";
import { formatDuration, formatEuros, formatMoney, formatTime, plural } from "../domain/format";
import type { StayOffer } from "../domain/stays";
import type { TripSummary } from "../domain/summary";

/** Text about options, built from search results only, so every price in it is a found one. */

export function describeFlight({ airline, price, outbound, inbound }: FlightOffer): string {
  const legs = [outbound, inbound].map(
    ({ from, to, departAt, durationMinutes, stops }) =>
      `${from}-${to} at ${formatTime(departAt)}${durationMinutes ? `, ${formatDuration(durationMinutes)}` : ""}, ${stops ? plural(stops, "stop") : "direct"}`,
  );
  return `${airline}, ${formatMoney(price)}, ${legs.join("; ")}`;
}

export function describeStay({ name, price, rating, room, refundable }: StayOffer): string {
  const parts = [name, formatMoney(price), room, rating && `rated ${rating}`];
  return [...parts, refundable ? "refundable" : "not refundable"].filter(Boolean).join(", ");
}

export function describeSummary({ totals, left }: TripSummary): string {
  const total = totals.map(formatMoney).join(" plus ");
  if (left === null) return `Your trip comes to ${total}.`;
  if (left < 0) return `Your trip comes to ${total}, which is ${formatEuros(-left)} over your budget.`;
  return `Your trip comes to ${total}, with ${formatEuros(left)} left from your budget.`;
}
