import type { FlightOffer } from "./flights";
import { addUp, type Money } from "./money";
import type { StayOffer } from "./stays";

export interface TripItem {
  kind: "flight" | "stay";
  title: string;
  price: Money;
}

export interface TripSummary {
  items: TripItem[];
  /** One total per currency. */
  totals: Money[];
  /** Euros left from the budget, negative when over it. Null when that cannot be said for sure. */
  left: number | null;
  /** True when the flight's price no longer holds, so the total may have changed. */
  expired: boolean;
}

interface Choices {
  flight: FlightOffer | null;
  stay: StayOffer | null;
  budget: number | null;
  /** True once the flight is being booked, because its price is then checked or paid. */
  settled?: boolean;
}

export function summarise({ flight, stay, budget, settled = false }: Choices, now = Date.now()): TripSummary {
  const items: TripItem[] = [];
  if (flight) {
    const { outbound, airline, price } = flight;
    items.push({
      kind: "flight",
      title: `${outbound.from} to ${outbound.to} and back, ${airline}`,
      price,
    });
  }
  if (stay) items.push({ kind: "stay", title: stay.name, price: stay.price });

  const costs = [flight?.price, stay?.price, stay?.payAtStay].filter((cost) => cost != null);
  const totals = addUp(costs);
  const [total] = totals;
  const expired = flight !== null && !settled && Date.parse(flight.expiresAt) <= now;
  const comparable = !expired && budget !== null && totals.length === 1 && total?.currency === "EUR";
  const left = comparable ? Math.round((budget - total.amount) * 100) / 100 : null;
  return { items, totals, left, expired };
}
