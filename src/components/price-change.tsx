import { TrendingDown, TrendingUp } from "lucide-react";
import { formatDate } from "../domain/format";
import type { Money } from "../domain/money";
import { type EarlierPrice, priceChange } from "../domain/price-history";
import { Hint } from "./section";
import { useMoney } from "../lib/use-money";

const seen = ({ at }: EarlierPrice) => (at ? `on ${formatDate(at.slice(0, 10))}` : "before booking");

/** What the same option cost before. Shows nothing unless a provider really gave another price. */
export function PriceChange({ offer, all = false }: { offer: { price: Money; earlier?: EarlierPrice[] }; all?: boolean }) {
  const { money } = useMoney();
  const change = priceChange(offer);
  if (!change) return null;
  const { previous, difference, isLower } = change;
  const Icon = isLower ? TrendingDown : TrendingUp;
  return (
    <span className="grid gap-0.5">
      <strong className={`inline-flex items-center gap-1 text-[0.8125rem] ${isLower ? "text-success" : "text-warning"}`}>
        <Icon aria-hidden className="size-3.5 shrink-0" />
        {money(difference)} {isLower ? "lower" : "higher"}
      </strong>
      <Hint>Previously {money(previous.price)}</Hint>
      {all &&
        offer.earlier!.map((one, index) => (
          <Hint key={index}>
            {money(one.price)} {seen(one)}
          </Hint>
        ))}
    </span>
  );
}
