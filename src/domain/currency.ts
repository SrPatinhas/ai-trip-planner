import { formatMoney } from "./format";
import type { Money } from "./money";

/** The currencies to show prices in. Budgets, bookings and price watches stay in the currency of the provider. */
export const CURRENCIES = ["EUR", "USD", "GBP", "BRL", "CHF", "CAD", "AUD", "JPY", "SEK", "NOK", "DKK", "PLN"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const isCurrency = (value: string): value is Currency => (CURRENCIES as readonly string[]).includes(value);

/** What one euro is worth in each currency. */
export interface Rates {
  date: string;
  rates: Record<string, number>;
}

/** The currency to show prices in, with the rates to get there. */
export interface Exchange extends Rates {
  to: Currency;
}

/** The price in the chosen currency, or null when it is in it already or its rate is not known. */
export function converted({ amount, currency }: Money, { to, rates }: Exchange): Money | null {
  const [from, into] = [currency === "EUR" ? 1 : rates[currency], to === "EUR" ? 1 : rates[to]];
  return currency !== to && from && into ? { amount: (amount / from) * into, currency: to } : null;
}

/** Writes a price in the chosen currency. The sign says that it is not the exact price. */
export function showMoney(price: Money, exchange: Exchange | null): string {
  const shown = exchange && converted(price, exchange);
  return shown ? `≈\u00a0${formatMoney(shown)}` : formatMoney(price);
}

/** How `formatMoney` writes the currencies that providers use. */
const SIGNS: Record<string, string> = { "€": "EUR", US$: "USD", "£": "GBP" };
const PRICE = /(?<![\p{L}\d])(€|US\$|£)(\d[\d,]*(?:\.\d+)?)/gu;

/** Converts the prices inside a text of the planner. */
export const showPricesIn = (text: string, exchange: Exchange | null): string =>
  exchange
    ? text.replace(PRICE, (written, sign: string, amount: string) => {
        const price = { amount: Number(amount.replaceAll(",", "")), currency: SIGNS[sign]! };
        return converted(price, exchange) ? showMoney(price, exchange) : written;
      })
    : text;
