export interface Money {
  amount: number;
  /** ISO 4217 code. */
  currency: string;
}

const round = (amount: number): number => Math.round(amount * 100) / 100;

/** Adds prices up, one total per currency. Exchange rates are never guessed. */
export function addUp(prices: Money[]): Money[] {
  const totals = new Map<string, number>();
  for (const { amount, currency } of prices) {
    totals.set(currency, round((totals.get(currency) ?? 0) + amount));
  }
  return [...totals].map(([currency, amount]) => ({ amount, currency }));
}

export const samePrice = (a: Money, b: Money): boolean =>
  a.currency === b.currency && round(a.amount) === round(b.amount);
