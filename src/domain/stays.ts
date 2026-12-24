import { addUp, type Money } from "./money";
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

/**
 * The price with the fees paid on arrival. Fees in another currency are left
 * out, because exchange rates are never guessed. The page shows them apart.
 */
const inEuros = ({ price, payAtStay }: StayOffer): number =>
  payAtStay?.currency === "EUR" ? addUp([price, payAtStay])[0]!.amount : price.amount;

/** Splits the search results into stays within the nightly budget and the cheapest one overall. */
export function bestStays(
  offers: StayOffer[],
  query: StayQuery,
): { options: StayOffer[]; cheapest: StayOffer | null } {
  const sorted = [...offers].sort((a, b) => inEuros(a) - inEuros(b));
  const limit = query.nightlyBudget * nights(query);
  return {
    options: sorted
      .filter((offer) => offer.price.currency === "EUR" && inEuros(offer) <= limit)
      .slice(0, MAX_OPTIONS),
    cheapest: sorted[0] ?? null,
  };
}
