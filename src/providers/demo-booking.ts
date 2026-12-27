import type { BookResult } from "../domain/booking";
import { type Money, samePrice } from "../domain/money";
import type { BookingProvider, Offer, Order, Quote } from "./booking";

const INCREASE = 15;

/** Pretends to book. An offer's ID can ask for a price rise or a failure, so both can be tried. */
export class DemoBooking implements BookingProvider {
  async quote({ id, price }: Offer): Promise<Quote> {
    return { token: JSON.stringify({ id, amount: price.amount }), price };
  }

  async book(token: string, { price, key }: Order): Promise<BookResult> {
    const { id, amount } = JSON.parse(token) as { id: string; amount: number };
    if (!samePrice(price, { ...price, amount })) return { status: "price-changed", price: { ...price, amount } };
    if (id.endsWith("sold-out")) return { status: "failed", problem: "It just sold out." };
    if (id.endsWith("price-rise") && key.endsWith("-1")) {
      return { status: "price-changed", price: { ...price, amount: amount + INCREASE } };
    }
    return { status: "booked", id: `demo-${key}`, reference: "DEMO42" };
  }

  async cancel(): Promise<Money | null> {
    return null;
  }
}
