import { type ReactNode, useId, useState } from "react";
import type { Choice } from "../agent/state";
import { ActionButton } from "./action-button";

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
    <section className="card">
      <header className="card-header">
        <h2>{title}</h2>
        <small className="notice">{note}</small>
      </header>
      {choice.status === "idle" && <p>There is no current list. Search to get one.</p>}
      {choice.status === "searching" && <p>Searching…</p>}
      {choice.status === "failed" && <p className="error">{choice.problem}</p>}
      {choice.status === "ready" && (
        <fieldset className="options">
          <legend className="visually-hidden">{title}</legend>
          {choice.options.map((option, index) => (
            <label key={option.id} className="option">
              <input
                type="radio"
                name={name}
                checked={option.id === marked}
                onChange={() => setDraft({ list: choice.searchId, id: option.id })}
              />
              <span className="option-number">{index + 1}</span>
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
        <ActionButton className="quiet" blocked={disabled} onAction={onSearch}>
          {choice.status === "idle" ? "Search" : "Search again"}
        </ActionButton>
      )}
    </section>
  );
}
