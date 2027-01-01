import { LoaderCircle } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { currencyFormatter } from "../domain/format";
import type { Money } from "../domain/money";
import { Card, CardContent, CardHeader } from "./ui/card";
import { useMoney } from "../lib/use-money";

interface SectionProps extends Omit<ComponentProps<typeof Card>, "title"> {
  title: string;
  /** Says where the data comes from, or what to know about it. */
  note?: ReactNode;
}

/** One part of the trip, with its heading. */
export function Section({ title, note, children, ...props }: SectionProps) {
  return (
    <Card role="region" aria-label={title} {...props}>
      <CardHeader className="flex flex-wrap items-center justify-between gap-x-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {note}
      </CardHeader>
      <CardContent className="grid justify-items-start gap-3 *:min-w-0">{children}</CardContent>
    </Card>
  );
}

/** Says that something is invented or a test, so that nobody takes it for real. */
export const SourceNote = ({ children }: { children: ReactNode }) => (
  <small className="rounded-md bg-warning-soft px-2 py-0.5 text-xs text-warning">{children}</small>
);

/** Says that something is on its way. The icon stands still for who prefers less motion. */
export const Searching = ({ children = "Searching…" }: { children?: ReactNode }) => (
  <p role="status" className="flex items-center gap-2">
    <LoaderCircle aria-hidden className="size-4 animate-spin text-primary-strong" />
    {children}
  </p>
);

export const Hint = ({ className, ...props }: ComponentProps<"small">) => (
  <small className={cn("text-[0.8125rem] leading-snug text-muted-foreground", className)} {...props} />
);

/** One traveller's share of a price for everyone, in each currency. Rounded, so it says "about" when the shares don't add up. */
export function Each({ prices, travellers }: { prices: Money[]; travellers: number }) {
  const { convert } = useMoney();
  if (travellers < 2) return null;
  const shares = prices.map((price) => {
    const { amount, currency } = convert(price);
    const formatter = currencyFormatter(currency);
    const digits = formatter.resolvedOptions().maximumFractionDigits ?? 0;
    return {
      isExact: currency === price.currency && Math.round(amount * 10 ** digits) % travellers === 0,
      text: formatter.format(amount / travellers),
    };
  });
  return (
    <Hint>
      {shares.every(({ isExact }) => isExact) ? "" : "about "}
      {shares.map(({ text }) => text).join(" + ")} each
    </Hint>
  );
}

/** A label above its field. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid content-end gap-1 text-[0.8125rem] text-muted-foreground *:w-full *:text-foreground">
      {label}
      {children}
    </label>
  );
}

/** As many columns of fields as fit. */
export const FIELDS = "grid w-full grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] items-end gap-3";
