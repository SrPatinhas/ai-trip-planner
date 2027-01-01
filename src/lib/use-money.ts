import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { converted, type Currency, type Exchange, type Rates, showMoney, showPricesIn } from "../domain/currency";
import type { Money } from "../domain/money";

/** Null while prices stay in the currency of the provider. */
export const ExchangeContext = createContext<Exchange | null>(null);

/** How the page writes prices. Where the user approves or has booked something, `about` goes next to the provider's own price. */
export function useMoney() {
  const exchange = useContext(ExchangeContext);
  return useMemo(
    () => ({
      money: (price: Money): string => showMoney(price, exchange),
      euros: (amount: number): string => showMoney({ amount, currency: "EUR" }, exchange),
      /** The same for the prices inside a text of the planner. */
      pricesIn: (text: string): string => showPricesIn(text, exchange),
      convert: (price: Money): Money => (exchange && converted(price, exchange)) ?? price,
      /** The price in the chosen currency in brackets, or nothing when that is the same. */
      about: (price: Money): string => (exchange && converted(price, exchange) ? ` (${showMoney(price, exchange)})` : ""),
    }),
    [exchange],
  );
}

/** One price, for a place that can't use the hook. */
export const Price = ({ of }: { of: Money }): string => useMoney().money(of);

/** A text of the planner with its prices in the chosen currency. */
export const Converted = ({ children }: { children: string }): string => useMoney().pricesIn(children);

const ratesSchema = z.object({ date: z.string(), rates: z.record(z.string(), z.number().positive()) });

async function loadRates(): Promise<Rates> {
  const response = await fetch("/api/rates");
  if (!response.ok) throw new Error(`The rates answered ${response.status}`);
  return ratesSchema.parse(await response.json());
}

/** The rates for the chosen currency, loaded once they are needed. `failed` says that prices stay as they are for now. */
export function useExchange(currency: Currency | null): { exchange: Exchange | null; failed: boolean } {
  const [rates, setRates] = useState<Rates | "failed">();
  const isNeeded = currency !== null;
  useEffect(() => {
    if (!isNeeded) return;
    let isCurrent = true;
    loadRates().then(
      (loaded) => isCurrent && setRates(loaded),
      (error: unknown) => {
        console.warn("Could not load the exchange rates", error);
        if (isCurrent) setRates((last) => last ?? "failed");
      },
    );
    return () => void (isCurrent = false);
  }, [isNeeded]);
  const exchange = useMemo(() => (currency && rates && rates !== "failed" ? { to: currency, ...rates } : null), [currency, rates]);
  return { exchange, failed: isNeeded && rates === "failed" };
}
