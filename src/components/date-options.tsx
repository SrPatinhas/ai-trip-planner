import { CalendarPlus } from "lucide-react";
import { type FormEvent, type RefObject, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { canPrice, costsOf, type DateRequest, dateOptions, datesLocked, lowest, MAX_DATE_OPTIONS, viewOf } from "../agent/date-options";
import { type DateOption, stayDates, type TripState } from "../agent/state";
import { isHeld } from "../domain/booking";
import { formatDateRange, formatMoney, plural } from "../domain/format";
import { fullPrice } from "../domain/stays";
import { hasStayWishes, nights } from "../domain/trip";
import { useRenderAt } from "../lib/use-render-at";
import { ActionButton } from "./action-button";
import { Field, FIELDS, Hint, Section } from "./section";
import { Badge } from "./ui/badge";
import { Input } from "./ui/input";

/** Each resolves to why nothing was done, or to null. */
export interface DateActions {
  onAdd: (request: DateRequest) => Promise<string | null>;
  onChoose: (id: string) => Promise<string | null>;
  onPrice: (id: string) => Promise<string | null>;
  onRemove: (id: string) => Promise<string | null>;
}

/** The part of the planner that compares dates and adds others. */
export function DateOptions({ trip, ...actions }: { trip: TripState } & DateActions) {
  const section = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { details, alternatives, busy } = trip;
  if (!details.departOn || !details.returnOn) return null;
  const locked = datesLocked(trip);
  if (locked && alternatives.length === 0) return null;
  const isFull = alternatives.length + 1 >= MAX_DATE_OPTIONS;

  async function add() {
    const problem = await actions.onAdd({ action: "add", departOn: from, returnOn: to });
    if (!problem) {
      setFrom("");
      setTo("");
    }
    return problem;
  }

  return (
    <Section title="Date options" ref={section} tabIndex={-1}>
      {alternatives.length > 0 && <DateCards trip={trip} next={section} {...actions} className="grid w-full gap-3" />}
      {locked ? (
        <Hint>These dates are booked, or a booking is running. You can still look at the others.</Hint>
      ) : isFull ? (
        <Hint>You can compare {MAX_DATE_OPTIONS} date options. Remove one to add another.</Hint>
      ) : (
        <>
          <Hint>Compare other dates. Your trip keeps its own until you choose.</Hint>
          <div className="flex flex-wrap items-center gap-2">
            {[-7, 7].map((days) => (
              <ActionButton key={days} quiet blocked={busy} next={section} onAction={() => actions.onAdd({ action: "shift", days })}>
                One week {days < 0 ? "earlier" : "later"}
              </ActionButton>
            ))}
          </div>
          <form className="grid w-full gap-3" onSubmit={(event: FormEvent) => event.preventDefault()}>
            <div className={FIELDS}>
              <Field label="Other departure">
                <Input type="date" value={from} onChange={({ target }) => setFrom(target.value)} />
              </Field>
              <Field label="Other return">
                <Input type="date" value={to} min={from || undefined} onChange={({ target }) => setTo(target.value)} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <ActionButton quiet blocked={busy || !from || !to} next={section} onAction={add}>
                <CalendarPlus aria-hidden />
                Add these dates
              </ActionButton>
            </div>
          </form>
        </>
      )}
    </Section>
  );
}

interface DateCardsProps extends Omit<DateActions, "onAdd"> {
  trip: TripState;
  /** Gets the focus when a pressed button goes away. */
  next: RefObject<HTMLElement | null>;
  className?: string;
  /** For a row that scrolls sideways. */
  itemClassName?: string;
}

/** Every date option with what it costs. The letters are the ones that the user can say or type. */
export function DateCards({ trip, next, className, itemClassName, onChoose, onPrice, onRemove }: DateCardsProps) {
  const options = dateOptions(trip);
  const cheapest = lowest(options);
  const expiries = options.flatMap((option) => costsOf(option).flight?.expiresAt ?? []);
  // After each one, the next one counts.
  useRenderAt(expiries.filter((time) => Date.parse(time) > Date.now()).toSorted()[0]);
  const isBooked = (["flight", "stay"] as const).every((kind) =>
    trip.booking?.items.some((item) => item.kind === kind && item.status === "booked"),
  );
  const flightSettled = Boolean(trip.booking?.running || isHeld(trip.booking, "flight"));
  const locked = datesLocked(trip);
  return (
    <ol className={className}>
      {options.map((option) => {
        const { id, letter, departOn, returnOn } = option;
        const isOwn = id === trip.option.id;
        return (
          <li
            key={id}
            aria-label={`Option ${letter}`}
            className={cn("flex flex-col gap-3 rounded-xl border bg-card p-4", isOwn && "border-primary ring-1 ring-primary", itemClassName)}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold">
                {letter}
              </span>
              <strong className="mr-auto">
                {departOn && returnOn ? formatDateRange(departOn, returnOn) : "No dates yet"}
              </strong>
              {isOwn && <Badge>Your trip</Badge>}
              {id === cheapest && <Badge variant="success">Lowest total</Badge>}
            </div>
            <Costs option={option} dates={stayDates(viewOf(trip, id))} isBooked={isOwn && isBooked} flightSettled={isOwn && flightSettled} />
            {!isOwn && !locked && (
              <div className="mt-auto flex flex-wrap items-center gap-2">
                <ActionButton blocked={trip.busy} next={next} label={`Choose option ${letter}`} onAction={() => onChoose(id)}>
                  Choose
                </ActionButton>
                {canPrice(option, hasStayWishes(trip.details)) && (
                  <ActionButton quiet blocked={trip.busy} next={next} label={`Check prices of option ${letter}`} onAction={() => onPrice(id)}>
                    Check prices
                  </ActionButton>
                )}
                <ActionButton quiet blocked={trip.busy} next={next} label={`Remove option ${letter}`} onAction={() => onRemove(id)}>
                  Remove
                </ActionButton>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function Costs({ option, dates, isBooked, flightSettled }: { option: DateOption; dates: ReturnType<typeof stayDates>; isBooked: boolean; flightSettled: boolean }) {
  const { flights, stays } = option;
  const { flight, stay, totals, chosen, expired } = costsOf(option);
  const isSearching = flights.status === "searching" || stays.status === "searching";
  const part = (choice: DateOption["flights"] | DateOption["stays"], price: string | null) => {
    if (price) return choice.selectedId ? price : `from ${price}`;
    if (choice.status === "searching") return "Searching…";
    return choice.status === "failed" ? "None found" : "Not checked yet";
  };
  return (
    <div className="grid gap-1 text-sm">
      {dates && <span className="text-muted-foreground">{plural(nights(dates), "night")}</span>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 [&>dd]:text-right [&>dd]:tabular-nums">
        <dt>Flights</dt>
        <dd>{part(flights, flight && formatMoney(flight.price))}</dd>
        <dt>Stay</dt>
        <dd>{part(stays, stay && formatMoney(fullPrice(stay)))}</dd>
        {totals && (
          <>
            <dt className="font-semibold">{isBooked ? "Booked" : chosen ? "Your choices" : "Estimated total"}</dt>
            <dd className="text-base font-semibold">{totals.map(formatMoney).join(" + ")}</dd>
          </>
        )}
      </dl>
      {expired && !flightSettled && !isSearching && <span className="text-warning">These prices have expired.</span>}
      {[flights, stays].map(({ problem }, index) => problem && <Hint key={index}>{problem}</Hint>)}
    </div>
  );
}
