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
  Pick<TripBasics, "destination" | "travellers"> & {
    /** The local date on which the flight arrives, which can be a day after it leaves. */
    checkIn: string;
    checkOut: string;
  };

export const MAX_STAYS = 5;

/**
 * The price with the fees paid on arrival. Fees in another currency are left
 * out, because exchange rates are never guessed. The page shows them apart.
 */
const inEuros = (offer: StayOffer): number => fullPrice(offer).amount;

/** What the stay costs in its own currency, with the fees on arrival when they can be added up. */
export const fullPrice = ({ price, payAtStay }: StayOffer): Money =>
  payAtStay?.currency === price.currency ? addUp([price, payAtStay])[0]! : price;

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
      .slice(0, MAX_STAYS),
    cheapest: sorted[0] ?? null,
  };
}
