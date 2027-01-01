import { Columns3 } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import type { Choice } from "../agent/state";
import type { ListName } from "../domain/list-view";
import { ActionButton } from "./action-button";
import { type BookingLock, CancelDialog, canCancel, LockNote, lockSaid } from "./booking-lock";
import { type CompareRow, CompareTable } from "./compare-table";
import { NothingFits } from "./list-controls";
import { Hint, Searching, Section, SourceNote } from "./section";
import { Button } from "./ui/button";

interface OptionListProps<Option> {
  title: string;
  /** Says where the data comes from. */
  note: string;
  list: ListName;
  choice: Choice<Option>;
  /** The options on screen, in their order. */
  shown: Option[];
  /** The name of the option in the trip. */
  chosen: string | undefined;
  controls: ReactNode;
  /** What the comparison shows. */
  rows: CompareRow<Option>[];
  name: (option: Option) => string;
  disabled: boolean;
  /** True when the trip has all that the search needs. */
  waiting: boolean;
  /** Both resolve to why nothing was done, or to null. */
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
  /** Set while the choice is booked. Comparing goes on, and changing it is explained first. */
  lock?: BookingLock | null;
  render: (option: Option) => ReactNode;
}

/** Search results as a numbered list with one choice. Shows nothing until a search is possible. */
export function OptionList<Option extends { id: string }>({
  title,
  note,
  list,
  choice,
  shown,
  chosen,
  controls,
  rows,
  name: nameOf,
  disabled,
  waiting,
  onSelect,
  onSearch,
  lock = null,
  render,
}: OptionListProps<Option>) {
  const name = useId();
  /** Marked here, but not sent yet, so that arrow keys can move through the list. */
  const [draft, setDraft] = useState<{ list: string | null; id: string }>();
  const [isComparing, setComparing] = useState(false);
  const [isAsking, setAsking] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  /** Explains the lock instead, as long as the choice is booked. */
  const unlessBooked = (action: () => Promise<string | null>) => async () => {
    if (!lock || !canCancel(lock)) return action();
    setAsking(true);
    return null;
  };
  const isShown = (id: string | null | undefined) => shown.some((option) => option.id === id);
  // A mark that a filter took off the screen can't be chosen by accident.
  const marked = draft?.list === choice.searchId && isShown(draft.id) ? draft.id : choice.selectedId;
  async function choose(id: string): Promise<string | null> {
    const refusal = await onSelect(id);
    // From here on, a choice in another tab shows here too. A newer mark stays.
    if (!refusal) setDraft((current) => (current?.id === id ? undefined : current));
    return refusal;
  }

  // A search normally starts by itself. This is for one that a restart of the agent cut off.
  if (choice.status === "idle" && !waiting && !isAsking) return null;

  return (
    <Section title={title} note={<SourceNote>{note}</SourceNote>} ref={section} tabIndex={-1}>
      {lock && <LockNote>{lockSaid(lock)}</LockNote>}
      {choice.status === "idle" && <p>There is no current list. Search to get one.</p>}
      {choice.status === "searching" && <Searching />}
      {choice.status === "failed" && <p className="text-destructive">{choice.problem}</p>}
      {choice.status === "ready" && controls}
      {choice.status === "ready" && shown.length === 0 && <NothingFits list={list} />}
      {choice.selectedId && !isShown(choice.selectedId) && <Hint>Your trip has {chosen}, which these filters or this order leave out.</Hint>}
      {choice.status === "ready" && shown.length > 1 && (
        <Button variant="outline" aria-expanded={isComparing} onClick={() => setComparing(!isComparing)}>
          <Columns3 aria-hidden />
          {isComparing ? "Close the comparison" : "Compare side by side"}
        </Button>
      )}
      {choice.status === "ready" && isComparing && shown.length > 1 && <CompareTable title={title} options={shown} rows={rows} name={nameOf} />}
      {choice.status === "ready" && (
        <fieldset className="grid w-full gap-2">
          <legend className="sr-only">{title}</legend>
          {shown.map((option, index) => (
            <label key={option.id} className="flex cursor-pointer flex-wrap items-center gap-3 rounded-lg border bg-secondary p-3 has-checked:border-primary has-checked:ring-1 has-checked:ring-primary has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring">
              <input
                type="radio"
                name={name}
                checked={option.id === marked}
                onChange={() => setDraft({ list: choice.searchId, id: option.id })}
              />
              <span className="text-muted-foreground tabular-nums">{index + 1}</span>
              {render(option)}
            </label>
          ))}
        </fieldset>
      )}
      {choice.status === "ready" && (
        <ActionButton blocked={disabled || !marked || !isShown(marked) || marked === choice.selectedId} onAction={unlessBooked(() => choose(marked!))}>
          {marked && marked === choice.selectedId ? (lock?.item.status === "booked" ? "Booked" : "Chosen") : "Choose this option"}
        </ActionButton>
      )}
      {choice.status !== "searching" && (
        <ActionButton quiet blocked={disabled} onAction={unlessBooked(onSearch)}>
          {choice.status === "idle" ? "Search" : "Search again"}
        </ActionButton>
      )}
      <CancelDialog lock={lock} open={isAsking} onOpen={setAsking} isChange next={section} />
    </Section>
  );
}
