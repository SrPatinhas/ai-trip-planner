import { worthKeeping } from "./list-view";
import { addUp, type Money } from "./money";
import type { EarlierPrice } from "./price-history";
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
  /** From this moment on, in UTC, cancelling costs something. Null when the provider doesn't say. */
  feeFrom?: string | null;
  /** Missing in trips from before the app read it, like the ones below. */
  breakfast?: boolean;
  photo?: string | null;
  /** The official class, from 1 to 5. */
  stars?: number | null;
  /** The code of its country, as the provider states it. */
  country?: string | null;
  /** What it cost in earlier searches, the latest first. Only there when the price changed. */
  earlier?: EarlierPrice[];
}

export type StayQuery = StayWishes &
  Pick<TripBasics, "destination" | "travellers"> & {
    /** The local date on which the flight arrives, which can be a day after it leaves. */
    checkIn: string;
    checkOut: string;
    /** The code of the country that the flights go to. Several countries can have a city with this name. */
    country?: string | null;
    /** For a stop: the country of the first destination, where the search looks first. */
    near?: string | null;
  };

/**
 * The price with the fees paid on arrival. Fees in another currency are left
 * out, because exchange rates are never guessed. The page shows them apart.
 */
const inEuros = (offer: StayOffer): number => fullPrice(offer).amount;

/** What the user pays for it now and on arrival, each in its own currency. */
export const allPrices = ({ price, payAtStay }: StayOffer): Money[] => (payAtStay ? [price, payAtStay] : [price]);

/** What the stay costs in its own currency, with the fees on arrival when they can be added up. */
export const fullPrice = ({ price, payAtStay }: StayOffer): Money =>
  payAtStay?.currency === price.currency ? addUp([price, payAtStay])[0]! : price;

/** The country that all of them are in. Null when one doesn't say, or when a search near a border found both sides. */
export function sharedCountry(offers: StayOffer[]): string | null {
  const [first, ...others] = new Set(offers.map(({ country }) => country ?? null));
  return others.length === 0 ? (first ?? null) : null;
}

/** Splits the search results into stays within the nightly budget and the cheapest one overall. */
export function bestStays(
  offers: StayOffer[],
  query: StayQuery,
): { options: StayOffer[]; cheapest: StayOffer | null } {
  const sorted = [...offers].sort((a, b) => inEuros(a) - inEuros(b));
  const limit = query.nightlyBudget * nights(query);
  return {
    options: worthKeeping(
      "stays",
      sorted.filter((offer) => offer.price.currency === "EUR" && inEuros(offer) <= limit),
    ),
    cheapest: sorted[0] ?? null,
  };
}
