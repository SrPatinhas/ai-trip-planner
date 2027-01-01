import type { RefObject } from "react";
import { answered, bestDates, type DateResearch, datesToTake, describeFees, describeStay, lowestOf, lowestOption, type PriceRange, rangesOf, type ResearchOption } from "../../domain/date-research";
import { formatDateRange, plural } from "../../domain/format";
import { ActionButton } from "../action-button";
import { Hint, SourceNote } from "../section";
import { Badge } from "../ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import { Price, useMoney } from "../../lib/use-money";

interface ResearchCardsProps {
  research: DateResearch;
  busy: boolean;
  /** Without a departure, it takes the best dates of the option. */
  onTake: (researchId: string, option: string, departOn: string | null) => Promise<string | null>;
  /** Gets the focus when a pressed button goes away. */
  next: RefObject<HTMLElement | null>;
}

/** What the agents found for each month or date. The numbers are the ones that the user can say or type. */
export function ResearchCards({ research, busy, onTake, next }: ResearchCardsProps) {
  const lowest = lowestOption(research.options);
  return (
    <section aria-label="Months and dates to choose from">
      <ol className="mx-auto flex w-full max-w-3xl snap-x scroll-px-4 items-start gap-3 overflow-x-auto [scrollbar-width:thin] px-4 pt-1 pb-4 sm:scroll-px-6 sm:px-6">
        {research.options.map((option, index) => (
          <li key={option.id} aria-label={option.label} className="flex w-[min(20rem,85vw)] shrink-0 snap-start flex-col gap-3 rounded-xl border bg-card p-4 shadow-soft">
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-[0.8125rem] font-semibold">
                {index + 1}
              </span>
              <strong className="mr-auto">{option.label}</strong>
              {option.id === lowest && <Badge variant="success">Lowest total</Badge>}
            </div>
            <Prices research={research} option={option} />
            <Choices option={option} busy={busy} next={next} onTake={(departOn) => onTake(research.id, option.id, departOn)} />
          </li>
        ))}
      </ol>
    </section>
  );
}

function Prices({ research, option }: { research: DateResearch; option: ResearchOption }) {
  const { money } = useMoney();
  const { flights, stays } = rangesOf(option);
  const counts = [flights && plural(flights.count, "flight price"), stays && plural(stays.count, "stay price")].filter(Boolean).join(" and ");
  const fees = describeFees([option], money);
  const left = (flights?.left ?? 0) + (stays?.left ?? 0);
  const problem = option.dates.flatMap((one) => one.flights.problem ?? one.stays.problem ?? [])[0];
  return (
    <div className="grid gap-2 text-sm">
      <table className="w-full text-right tabular-nums [&_td]:py-0.5 [&_th]:font-normal">
        <caption className="pb-1 text-left text-muted-foreground">For everyone and the whole trip: {describeStay(research, option)}</caption>
        <thead className="text-[0.8125rem] text-muted-foreground">
          <tr>
            <td />
            <th scope="col">Lowest</th>
            <th scope="col">Average</th>
            <th scope="col">Highest</th>
          </tr>
        </thead>
        <tbody>
          <Row name="Flights" range={flights} />
          <Row name="Stays" range={stays} />
        </tbody>
      </table>
      <Hint>
        {counts ? `From ${counts}` : "No prices"}
        {option.isMonth && `, for ${answered(option)} of ${plural(option.dates.length, "date")}`}.{left > 0 && ` ${plural(left, "price")} in another currency left out.`}
      </Hint>
      {fees && <Hint>{fees}</Hint>}
      {answered(option) < option.dates.length && problem && <Hint>{problem}</Hint>}
      <div>
        <SourceNote>Test prices</SourceNote>
      </div>
    </div>
  );
}

const Row = ({ name, range }: { name: string; range: PriceRange | null }) => (
  <tr>
    <th scope="row" className="text-left">
      {name}
    </th>
    {range ? (
      <>
        <td className="font-semibold"><Price of={range.lowest} /></td>
        <td><Price of={range.average} /></td>
        <td><Price of={range.highest} /></td>
      </>
    ) : (
      <td colSpan={3} className="text-muted-foreground">
        None found
      </td>
    )}
  </tr>
);

interface ChoicesProps extends Pick<ResearchCardsProps, "busy" | "next"> {
  option: ResearchOption;
  onTake: (departOn: string | null) => Promise<string | null>;
}

function Choices({ option, busy, next, onTake }: ChoicesProps) {
  const { money } = useMoney();
  const { dates, isMonth, label } = option;
  const best = bestDates(option);
  const taken = datesToTake(option);
  const others = isMonth ? dates.filter((one) => one !== taken && lowestOf(one).flight) : [];
  return (
    <>
      {taken && (
        <div className="grid justify-items-start gap-2 border-t pt-3 text-sm">
          <p>
            {isMonth && (best ? "Lowest together: " : "Lowest flight: ")}
            {isMonth && <strong>{formatDateRange(taken.departOn, taken.returnOn)}</strong>}
            {best && `${isMonth ? ", " : "Lowest together: "}${money(best.total)}`}
          </p>
          <ActionButton blocked={busy} next={next} label={`Choose ${isMonth ? `${formatDateRange(taken.departOn, taken.returnOn)}, the best dates in ${label}` : label}`} onAction={() => onTake(null)}>
            {isMonth ? "Choose these dates" : "Choose"}
          </ActionButton>
        </div>
      )}
      {others.length > 0 && (
        <Collapsible className="-mx-2 text-sm">
          <CollapsibleTrigger>Other dates in {label}</CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="grid gap-2 px-2 pt-2" aria-label={`Other dates in ${label}`}>
              {others.map((one) => {
                const { flight, stay, total } = lowestOf(one);
                const when = formatDateRange(one.departOn, one.returnOn);
                return (
                  <li key={one.departOn} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="grid">
                      {when}
                      <Hint>{total ? `from ${money(total)} together` : stay ? `flights ${money(flight!)}, stays ${money(stay)}` : `flights from ${money(flight!)}, no stays`}</Hint>
                    </span>
                    <ActionButton quiet blocked={busy} next={next} label={`Choose ${when}`} onAction={() => onTake(one.departOn)}>
                      Choose
                    </ActionButton>
                  </li>
                );
              })}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </>
  );
}
