import { useEffect, useState } from "react";
import { SEARCH_AGAIN } from "../agent/replies";
import { selected, type TripState } from "../agent/state";
import { isHeld } from "../domain/booking";
import { formatEuros, formatMoney } from "../domain/format";
import { summarise } from "../domain/summary";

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
    <section className="card">
      <h2>Trip summary</h2>
      <table className="summary">
        <tbody>
          {items.map(({ kind, title, price }) => (
            <tr key={kind}>
              <th scope="row">{title}</th>
              <td>{formatMoney(price)}</td>
            </tr>
          ))}
          {stay?.payAtStay && (
            <tr>
              <th scope="row">Taxes and fees paid at the stay</th>
              <td>{formatMoney(stay.payAtStay)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td>{totals.map(formatMoney).join(" + ")}</td>
          </tr>
        </tfoot>
      </table>
      {expired && <p className="error">The flight's price has expired. {SEARCH_AGAIN}</p>}
      {left !== null && (
        <p className={left < 0 ? "error" : undefined}>
          {left < 0 ? `${formatEuros(-left)} over your budget` : `${formatEuros(left)} left from your budget`}
        </p>
      )}
      <small>To swap an item, choose another option from its list.</small>
    </section>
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
