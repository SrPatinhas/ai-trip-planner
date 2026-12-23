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
  /** Euros left from the budget, negative when over it. Null when a price is in another currency. */
  left: number | null;
}

interface Choices {
  flight: FlightOffer | null;
  stay: StayOffer | null;
  budget: number | null;
}

export function summarise({ flight, stay, budget }: Choices): TripSummary {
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
  const comparable = budget !== null && totals.length === 1 && total?.currency === "EUR";
  return { items, totals, left: comparable ? Math.round((budget - total.amount) * 100) / 100 : null };
}
