import { selected, type TripState } from "../agent/state";
import { formatEuros, formatMoney } from "../domain/format";
import { summarise } from "../domain/summary";

/** Every chosen item and one total. Choosing another option above swaps the item. */
export function Summary({ trip }: { trip: TripState }) {
  const stay = selected(trip.stays);
  const { items, totals, left } = summarise({
    flight: selected(trip.flights),
    stay,
    budget: trip.details.budget,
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
      {left !== null && (
        <p className={left < 0 ? "error" : undefined}>
          {left < 0 ? `${formatEuros(-left)} over your budget` : `${formatEuros(left)} left from your budget`}
        </p>
      )}
      <small>To swap an item, choose another option from its list.</small>
    </section>
  );
}
