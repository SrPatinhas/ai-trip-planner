import type { FlightOffer } from "./flights";
import { addUp, type Money } from "./money";
import type { StayOffer } from "./stays";

/** A chosen stay, with its place when the trip has several. */
export interface PlacedStay {
  /** Names it in the trip and in bookings. */
  key: string;
  offer: StayOffer;
  place: string | null;
}

export interface TripItem {
  key: string;
  kind: "flight" | "stay";
  title: string;
  price: Money;
  /** Collected by the stay on arrival, on top of the price. */
  payAtStay: Money | null;
}

/** Something to do, at its lowest price for everyone. It is booked elsewhere. */
export interface TripExtra {
  key: string;
  title: string;
  price: Money;
}

export interface TripSummary {
  items: TripItem[];
  /** Counted in the totals, which are estimates as soon as there is one. */
  extras: TripExtra[];
  /** One total per currency. */
  totals: Money[];
  /** Euros left from the budget, negative when over it. Null when that cannot be said for sure. */
  left: number | null;
  /** True when the flight's price no longer holds, so the total may have changed. */
  expired: boolean;
}

interface Choices {
  flight: FlightOffer | null;
  stays: PlacedStay[];
  extras?: TripExtra[];
  budget: number | null;
  /** True once the flight is being booked, because its price is then checked or paid. */
  settled?: boolean;
}

export function summarise({ flight, stays, extras = [], budget, settled = false }: Choices, now = Date.now()): TripSummary {
  const items: TripItem[] = [];
  if (flight) {
    const { outbound, airline, price } = flight;
    items.push({
      key: "flight",
      kind: "flight",
      title: `${outbound.from} to ${outbound.to} and back, ${airline}`,
      price,
      payAtStay: null,
    });
  }
  for (const { key, offer, place } of stays) {
    // The same name can be in two cities.
    const title = place ? `${offer.name}, ${place}` : offer.name;
    items.push({ key, kind: "stay", title, price: offer.price, payAtStay: offer.payAtStay });
  }

  const totals = addUp([...items.flatMap(({ price, payAtStay }) => (payAtStay ? [price, payAtStay] : [price])), ...extras.map(({ price }) => price)]);
  const [total] = totals;
  const expired = flight !== null && !settled && Date.parse(flight.expiresAt) <= now;
  const comparable = !expired && budget !== null && totals.length === 1 && total?.currency === "EUR";
  const left = comparable ? Math.round((budget - total.amount) * 100) / 100 : null;
  return { items, extras, totals, left, expired };
}
