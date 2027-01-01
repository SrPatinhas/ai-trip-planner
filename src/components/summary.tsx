import { Fragment } from "react";
import { SEARCH_AGAIN } from "../agent/replies";
import { selected, type TripState } from "../agent/state";
import { summaryOf } from "../agent/summary";

import type { Money } from "../domain/money";
import { useRenderAt } from "../lib/use-render-at";
import { Hint, Section } from "./section";
import { Price, useMoney } from "../lib/use-money";

/** Every chosen item and one total. Choosing another option above swaps the item. */
export function Summary({ trip }: { trip: TripState }) {
  const { money, euros } = useMoney();
  const flight = selected(trip.flights);
  useRenderAt(flight?.expiresAt);
  const { items, extras, totals, left, expired } = summaryOf(trip);
  if (items.length + extras.length === 0) return null;

  return (
    <Section title="Trip summary">
      <table className="w-full">
        <tbody>
          {items.map(({ key, title, price, payAtStay }) => (
            <Fragment key={key}>
              <Row label={title} price={price} />
              {payAtStay && <Row label={`Taxes and fees paid at ${title}`} price={payAtStay} />}
            </Fragment>
          ))}
          {extras.map(({ key, title, price }) => (
            <Row key={key} label={`${title}, estimated`} price={price} />
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t text-lg font-semibold *:pt-3">
            <th scope="row" className="text-left">{extras.length > 0 ? "Estimated total" : "Total"}</th>
            <td className="text-right tabular-nums">{totals.map(money).join(" + ")}</td>
          </tr>
        </tfoot>
      </table>
      {expired && <p className="text-destructive">The flight's price has expired. {SEARCH_AGAIN}</p>}
      {left !== null && (
        <p className={left < 0 ? "text-destructive" : undefined}>
          {left < 0 ? `${euros(-left)} over your budget` : `${euros(left)} left from your budget`}
        </p>
      )}
      {extras.length > 0 && <Hint>Experiences count with their lowest price for each traveller. The final price is on Viator.</Hint>}
      <Hint>To swap an item, choose another option from its list.</Hint>
    </Section>
  );
}

const Row = ({ label, price }: { label: string; price: Money }) => (
  <tr className="border-b last:border-0">
    <th scope="row" className="py-2 text-left font-normal">{label}</th>
    <td className="py-2 pl-3 text-right whitespace-nowrap tabular-nums"><Price of={price} /></td>
  </tr>
);
