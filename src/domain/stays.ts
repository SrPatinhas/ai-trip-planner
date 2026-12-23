import type { Money } from "./money";
import { nights, type StayWishes, type TripBasics } from "./trip";

export interface StayOffer {
  id: string;
  name: string;
  address: string | null;
  /** Guest rating out of 10. */
  rating: number | null;
  room: string;
  /** Total for all nights and travellers, without `payAtStay`. */
  price: Money;
  /** Taxes and fees that the stay collects on arrival. */
  payAtStay: Money | null;
  refundable: boolean;
}

export type StayQuery = StayWishes &
  Pick<TripBasics, "destination" | "departOn" | "returnOn" | "travellers">;

const MAX_OPTIONS = 5;

/** Splits the search results into stays within the nightly budget and the cheapest one overall. */
export function bestStays(
  offers: StayOffer[],
  query: StayQuery,
): { options: StayOffer[]; cheapest: StayOffer | null } {
  const sorted = [...offers].sort((a, b) => a.price.amount - b.price.amount);
  const limit = query.nightlyBudget * nights(query);
  return {
    options: sorted
      .filter(({ price }) => price.currency === "EUR" && price.amount <= limit)
      .slice(0, MAX_OPTIONS),
    cheapest: sorted[0] ?? null,
  };
}
