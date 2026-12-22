import { type ReactNode, useId } from "react";
import type { Choice } from "../agent/state";

interface OptionListProps<Option> {
  title: string;
  /** Says where the data comes from. */
  note: string;
  choice: Choice<Option>;
  disabled: boolean;
  onSelect: (id: string) => void;
  onSearch: () => void;
  render: (option: Option) => ReactNode;
}

/** Search results as a numbered list with one choice. Shows nothing before the first search. */
export function OptionList<Option extends { id: string }>({
  title,
  note,
  choice,
  disabled,
  onSelect,
  onSearch,
  render,
}: OptionListProps<Option>) {
  const name = useId();
  if (choice.status === "idle") return null;

  return (
    <section className="card">
      <header className="card-header">
        <h2>{title}</h2>
        <small className="notice">{note}</small>
      </header>
      {choice.status === "searching" && <p>Searching…</p>}
      {choice.status === "failed" && <p className="error">{choice.problem}</p>}
      {choice.status === "ready" && (
        <fieldset className="options" disabled={disabled}>
          <legend className="visually-hidden">{title}</legend>
          {choice.options.map((option, index) => (
            <label key={option.id} className="option">
              <input
                type="radio"
                name={name}
                checked={option.id === choice.selectedId}
                onChange={() => onSelect(option.id)}
              />
              <span className="option-number">{index + 1}</span>
              {render(option)}
            </label>
          ))}
        </fieldset>
      )}
      {choice.status !== "searching" && (
        <button type="button" className="quiet" disabled={disabled} onClick={onSearch}>
          Search again
        </button>
      )}
    </section>
  );
}
