import { type FormEvent, useState } from "react";
import {
  type DetailChanges,
  type DetailField,
  MAX_TRAVELLERS,
  type TripDetails,
} from "../domain/trip";

interface DetailsFormProps {
  details: TripDetails;
  disabled: boolean;
  /** Resolves to false when the changes could not be saved. */
  onSave: (changes: DetailChanges) => Promise<boolean>;
}

const NUMBERS: readonly DetailField[] = ["travellers", "budget"];

export function DetailsForm({ details, disabled, onSave }: DetailsFormProps) {
  /** Only what the user typed and has not saved. Every other field shows the trip as it is. */
  const [edits, setEdits] = useState<Partial<Record<DetailField, string>>>({});

  const field = (name: DetailField) => ({
    name,
    value: edits[name] ?? String(details[name] ?? ""),
    onChange: ({ target }: { target: { value: string } }) =>
      setEdits((current) => ({ ...current, [name]: target.value })),
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const sent = Object.entries(edits) as [DetailField, string][];
    const changes: DetailChanges = {};
    for (const [name, text] of sent) {
      const value = text.trim() || null;
      changes[name] = value && NUMBERS.includes(name) ? Number(value) : value;
    }
    if (!(await onSave(changes))) return;

    // Show what the planner accepted, except where the user has typed again since.
    setEdits((current) => {
      const left = { ...current };
      for (const [name, text] of sent) if (left[name] === text) delete left[name];
      return left;
    });
  }

  return (
    <form className="card details" onSubmit={submit}>
      <h2>Trip details</h2>
      <label>
        From
        <input {...field("origin")} maxLength={80} />
      </label>
      <label>
        To
        <input {...field("destination")} maxLength={80} />
      </label>
      <label>
        Leave
        <input {...field("departOn")} type="date" />
      </label>
      <label>
        Return
        <input {...field("returnOn")} type="date" />
      </label>
      <label>
        Travellers
        <input {...field("travellers")} type="number" min={1} max={MAX_TRAVELLERS} />
      </label>
      <label>
        Total budget (€)
        <input {...field("budget")} type="number" min={1} step="any" />
      </label>
      <button type="submit" disabled={disabled}>
        Save details
      </button>
    </form>
  );
}
