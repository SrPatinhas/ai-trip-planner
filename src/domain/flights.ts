import type { Point } from "./geo";
import type { Money } from "./money";
import { worthKeeping } from "./list-view";
import type { EarlierPrice } from "./price-history";
import type { TripBasics } from "./trip";

export interface FlightLeg {
  /** IATA airport codes. */
  from: string;
  to: string;
  /** Local time at the airport, without an offset: 2027-05-12T09:40:00. */
  departAt: string;
  arriveAt: string;
  /** The time zones of both airports, such as "Europe/Lisbon". Missing when the provider does not say. */
  departZone?: string | null;
  arriveZone?: string | null;
  durationMinutes: number | null;
  stops: number;
  /** Every airport on the way, with the first and the last. Missing when the provider does not say where one is. */
  path?: { code: string; at: Point }[];
}

/** Whether something is allowed and for what fee. A null fee was not stated, which is not the same as free. */
export interface Condition {
  allowed: boolean;
  fee: Money | null;
}

/** What the airline states about a fare. Each part is null when it states nothing. */
export interface FlightTerms {
  /** For each traveller, on every flight of the trip. */
  bags: { cabin: number; checked: number } | null;
  refund: Condition | null;
  change: Condition | null;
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
  /** Missing in trips from before the app read them, like `logo`. */
  terms?: FlightTerms;
  logo?: string | null;
  /** What it cost in earlier searches, the latest first. Only there when the price changed. */
  earlier?: EarlierPrice[];
}

export type FlightQuery = Pick<
  TripBasics,
  "origin" | "destination" | "departOn" | "returnOn" | "travellers"
>;

/** Keeps offers that fly on the days asked for and that a list can show, cheapest first. */
export function bestFlights(offers: FlightOffer[], query: FlightQuery): FlightOffer[] {
  return worthKeeping(
    "flights",
    offers.filter(
      ({ outbound, inbound }) =>
        outbound.departAt.startsWith(query.departOn) &&
        inbound.departAt.startsWith(query.returnOn) &&
        outbound.from !== outbound.to,
    ),
  );
}
