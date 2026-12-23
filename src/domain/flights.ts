import type { Money } from "./money";
import type { CompleteDetails } from "./trip";

export interface FlightLeg {
  /** IATA airport codes. */
  from: string;
  to: string;
  /** Local time at the airport, without an offset: 2027-05-12T09:40:00. */
  departAt: string;
  arriveAt: string;
  durationMinutes: number | null;
  stops: number;
}

export interface FlightOffer {
  id: string;
  airline: string;
  /** Total for all travellers, both ways. */
  price: Money;
  outbound: FlightLeg;
  inbound: FlightLeg;
  /** When the provider stops honouring this offer, in UTC. */
  expiresAt: string;
}

export type FlightQuery = Pick<
  CompleteDetails,
  "origin" | "destination" | "departOn" | "returnOn" | "travellers"
>;

const MAX_OPTIONS = 5;

/** Keeps offers that fly on the days asked for, cheapest first. */
export function bestFlights(offers: FlightOffer[], query: FlightQuery): FlightOffer[] {
  return offers
    .filter(
      ({ outbound, inbound }) =>
        outbound.departAt.startsWith(query.departOn) &&
        inbound.departAt.startsWith(query.returnOn) &&
        outbound.from !== outbound.to,
    )
    .sort((a, b) => a.price.amount - b.price.amount)
    .slice(0, MAX_OPTIONS);
}
