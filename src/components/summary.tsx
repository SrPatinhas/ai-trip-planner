import { useEffect, useState } from "react";
import { SEARCH_AGAIN } from "../agent/replies";
import { selected, type TripState } from "../agent/state";
import { isHeld } from "../domain/booking";
import { formatEuros, formatMoney } from "../domain/format";
import { summarise } from "../domain/summary";
import { Hint, Section } from "./section";

/** Every chosen item and one total. Choosing another option above swaps the item. */
export function Summary({ trip }: { trip: TripState }) {
  const stay = selected(trip.stays);
  const flight = selected(trip.flights);
  useRenderAt(flight?.expiresAt);
  const { items, totals, left, expired } = summarise({
    flight,
    stay,
    budget: trip.details.budget,
    settled: trip.booking?.running || isHeld(trip.booking, "flight"),
  });
  if (items.length === 0) return null;

  return (
    <Section title="Trip summary">
      <table className="w-full">
        <tbody>
          {items.map(({ kind, title, price }) => (
            <tr key={kind} className="border-b last:border-0 [&>td]:py-2 [&>td]:pl-3 [&>td]:text-right [&>td]:whitespace-nowrap [&>td]:tabular-nums [&>th]:py-2 [&>th]:text-left [&>th]:font-normal">
              <th scope="row">{title}</th>
              <td>{formatMoney(price)}</td>
            </tr>
          ))}
          {stay?.payAtStay && (
            <tr className="border-b last:border-0 [&>td]:py-2 [&>td]:pl-3 [&>td]:text-right [&>td]:whitespace-nowrap [&>td]:tabular-nums [&>th]:py-2 [&>th]:text-left [&>th]:font-normal">
              <th scope="row">Taxes and fees paid at the stay</th>
              <td>{formatMoney(stay.payAtStay)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr className="border-t text-lg font-semibold *:pt-3">
            <th scope="row" className="text-left">Total</th>
            <td className="text-right tabular-nums">{totals.map(formatMoney).join(" + ")}</td>
          </tr>
        </tfoot>
      </table>
      {expired && <p className="text-destructive">The flight's price has expired. {SEARCH_AGAIN}</p>}
      {left !== null && (
        <p className={left < 0 ? "text-destructive" : undefined}>
          {left < 0 ? `${formatEuros(-left)} over your budget` : `${formatEuros(left)} left from your budget`}
        </p>
      )}
      <Hint>To swap an item, choose another option from its list.</Hint>
    </Section>
  );
}

/** Renders again at that moment, so that an open page notices that a price has expired. */
function useRenderAt(time: string | undefined): void {
  const [, render] = useState(0);
  useEffect(() => {
    const wait = time ? Date.parse(time) - Date.now() : 0;
    // Browsers cannot wait longer than 2^31 ms, and no offer lasts that long.
    if (wait <= 0 || wait > 2 ** 31 - 1) return;
    const timer = setTimeout(() => render((count) => count + 1), wait + 50);
    return () => clearTimeout(timer);
  }, [time]);
}
