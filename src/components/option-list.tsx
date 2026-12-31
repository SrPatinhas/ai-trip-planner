import { type ReactNode, useId, useState } from "react";
import type { Choice } from "../agent/state";
import { ActionButton } from "./action-button";
import { Section, SourceNote } from "./section";

interface OptionListProps<Option> {
  title: string;
  /** Says where the data comes from. */
  note: string;
  choice: Choice<Option>;
  disabled: boolean;
  /** True when the trip has all that the search needs. */
  waiting: boolean;
  /** Both resolve to why nothing was done, or to null. */
  onSelect: (id: string) => Promise<string | null>;
  onSearch: () => Promise<string | null>;
  render: (option: Option) => ReactNode;
}

/** Search results as a numbered list with one choice. Shows nothing until a search is possible. */
export function OptionList<Option extends { id: string }>({
  title,
  note,
  choice,
  disabled,
  waiting,
  onSelect,
  onSearch,
  render,
}: OptionListProps<Option>) {
  const name = useId();
  /** Marked here, but not sent yet, so that arrow keys can move through the list. */
  const [draft, setDraft] = useState<{ list: string | null; id: string }>();
  const marked = draft?.list === choice.searchId ? draft.id : choice.selectedId;
  async function choose(id: string): Promise<string | null> {
    const refusal = await onSelect(id);
    // From here on, a choice in another tab shows here too. A newer mark stays.
    if (!refusal) setDraft((current) => (current?.id === id ? undefined : current));
    return refusal;
  }

  // A search normally starts by itself. This is for one that a restart of the agent cut off.
  if (choice.status === "idle" && (disabled || !waiting)) return null;

  return (
    <Section title={title} note={<SourceNote>{note}</SourceNote>}>
      {choice.status === "idle" && <p>There is no current list. Search to get one.</p>}
      {choice.status === "searching" && <p>Searching…</p>}
      {choice.status === "failed" && <p className="text-destructive">{choice.problem}</p>}
      {choice.status === "ready" && (
        <fieldset className="grid w-full gap-2">
          <legend className="sr-only">{title}</legend>
          {choice.options.map((option, index) => (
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
        <ActionButton blocked={disabled || !marked || marked === choice.selectedId} onAction={() => choose(marked!)}>
          {marked && marked === choice.selectedId ? "Chosen" : "Choose this option"}
        </ActionButton>
      )}
      {choice.status !== "searching" && (
        <ActionButton quiet blocked={disabled} onAction={onSearch}>
          {choice.status === "idle" ? "Search" : "Search again"}
        </ActionButton>
      )}
    </Section>
  );
}
