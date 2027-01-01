import { TrendingDown, TrendingUp } from "lucide-react";
import { formatDate, formatMoney } from "../domain/format";
import type { Money } from "../domain/money";
import { type EarlierPrice, priceChange } from "../domain/price-history";
import { Hint } from "./section";

const seen = ({ at }: EarlierPrice) => (at ? `on ${formatDate(at.slice(0, 10))}` : "before booking");

/** What the same option cost before. Shows nothing unless a provider really gave another price. */
export function PriceChange({ offer, all = false }: { offer: { price: Money; earlier?: EarlierPrice[] }; all?: boolean }) {
  const change = priceChange(offer);
  if (!change) return null;
  const { previous, difference, isLower } = change;
  const Icon = isLower ? TrendingDown : TrendingUp;
  return (
    <span className="grid gap-0.5">
      <strong className={`inline-flex items-center gap-1 text-[0.8125rem] ${isLower ? "text-success" : "text-warning"}`}>
        <Icon aria-hidden className="size-3.5 shrink-0" />
        {formatMoney(difference)} {isLower ? "lower" : "higher"}
      </strong>
      <Hint>Previously {formatMoney(previous.price)}</Hint>
      {all &&
        offer.earlier!.map((one, index) => (
          <Hint key={index}>
            {formatMoney(one.price)} {seen(one)}
          </Hint>
        ))}
    </span>
  );
}
