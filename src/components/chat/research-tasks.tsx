import { Check, Circle, CircleAlert, LoaderCircle } from "lucide-react";
import { type DateResearch, describeTask, isDone, type SearchedDates } from "../../domain/date-research";
import { formatDateRange, plural } from "../../domain/format";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";

/** What each agent of a comparison is doing, one line for each date. */
export function ResearchTasks({ research: { options } }: { research: DateResearch }) {
  const isReady = (dates: SearchedDates[]) => dates.every(isDone);
  const active = options.filter(({ dates }) => !isReady(dates)).length;
  return (
    <Collapsible className="mb-5 w-full max-w-md rounded-xl border bg-card p-1.5 text-sm text-foreground shadow-soft">
      <CollapsibleTrigger className="font-semibold">
        <span aria-live="polite">{active > 0 ? `${plural(active, "agent")} searching` : "The agents are done"}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="grid gap-1 pt-1" aria-label="Agents">
          {options.map(({ id, label, dates }) => (
            <li key={id}>
              <Collapsible>
                <CollapsibleTrigger>
                  {label}
                  <span className="text-muted-foreground">
                    {dates.filter(isDone).length} of {dates.length} done
                  </span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <ul className="grid gap-1.5 px-2 py-1.5" aria-label={`Searches for ${label}`}>
                    {dates.map((one) => (
                      <li key={one.departOn} className="flex items-start gap-2">
                        <TaskIcon task={one} />
                        <span>
                          {formatDateRange(one.departOn, one.returnOn)}: <span className="text-muted-foreground">{describeTask(one)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The words next to it say the same. */
function TaskIcon({ task }: { task: SearchedDates }) {
  const { flights, stays } = task;
  if (flights.status === "waiting") return <Circle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
  if (!isDone(task)) return <LoaderCircle aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin text-primary-strong" />;
  return flights.status === "failed" || stays.status === "failed" ? (
    <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
  ) : (
    <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
  );
}
