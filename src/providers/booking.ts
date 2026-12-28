import type { BookResult, ItemKind } from "../domain/booking";
import type { Money } from "../domain/money";
import type { Party } from "../domain/travellers";
import { flightProvider } from "./flights";
import { stayProvider } from "./stays";

export interface Offer {
  id: string;
  price: Money;
}

/** A confirmed price, with the token that books it. */
export interface Quote {
  token: string;
  price: Money;
}

export interface Order {
  /** Unique for each attempt. Sent to the provider to recognise duplicates. */
  key: string;
  /** The price that the user approved. */
  price: Money;
  party: Party;
}

export interface BookingProvider {
  quote(offer: Offer): Promise<Quote>;
  /**
   * Books once and never retries. It throws nothing for a failed or doubtful
   * booking, because the caller has to tell those two apart.
   */
  book(token: string, order: Order): Promise<BookResult>;
  /** Cancels, and returns what the provider pays back when it says so. */
  cancel(id: string): Promise<Money | null>;
}

export function bookingProvider(env: Env, kind: ItemKind): BookingProvider {
  return kind === "flight" ? flightProvider(env) : stayProvider(env);
}
