import { type FormEvent, useState } from "react";
import type { SavedDetails } from "../agent/trip-agent";
import {
  type DetailChanges,
  type DetailField,
  MAX_TRAVELLERS,
  STAY_TYPES,
  type TripDetails,
} from "../domain/trip";

interface DetailsFormProps {
  details: TripDetails;
  disabled: boolean;
  /** Resolves to null when the changes could not be sent. */
  onSave: (changes: DetailChanges) => Promise<SavedDetails | null>;
}

const NUMBERS: readonly DetailField[] = ["travellers", "budget", "nightlyBudget"];

/** Turns the text of a field into the value the planner expects. An empty field changes nothing. */
function read(name: DetailField, text: string): unknown {
  const value = text.trim();
  if (!value) return null;
  if (name === "needsTransport") return value === "true";
  return NUMBERS.includes(name) ? Number(value) : value;
}

export function DetailsForm({ details, disabled, onSave }: DetailsFormProps) {
  /** Only what the user typed and has not saved. Every other field shows the trip as it is. */
  const [edits, setEdits] = useState<Partial<Record<DetailField, string>>>({});

  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const [refused, setRefused] = useState<DetailField[]>([]);

  const field = (name: DetailField) => ({
    name,
    "aria-invalid": refused.includes(name) || undefined,
    value: edits[name] ?? String(details[name] ?? ""),
    onChange: ({ target }: { target: { value: string } }) =>
      setEdits((current) => ({ ...current, [name]: target.value })),
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const sent = Object.entries(edits) as [DetailField, string][];
    const changes: DetailChanges = {};
    for (const [name, text] of sent) changes[name] = read(name, text);
    setResult(undefined);
    const saved = await onSave(changes);
    if (!saved) return setResult({ ok: false, text: "I couldn't confirm that this was saved. Check the trip before you try again." });
    setRefused(saved.refused);
    setResult(saved.problems.length > 0 ? { ok: false, text: saved.problems.join(" ") } : { ok: true, text: "Saved." });

    // Show what the planner accepted, except where the user has typed again since. What it refused stays to be fixed.
    setEdits((current) => {
      const left = { ...current };
      for (const [name, text] of sent) {
        if (left[name] === text && !saved.refused.includes(name)) delete left[name];
      }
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
        Travellers (18 or older)
        <input {...field("travellers")} type="number" min={1} max={MAX_TRAVELLERS} />
      </label>
      <label>
        Total budget (€)
        <input {...field("budget")} type="number" min={1} step="any" />
      </label>
      <label>
        Airport transport
        <select {...field("needsTransport")}>
          <option value="">Not decided</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </label>
      <label>
        Leaving for the airport from
        <input {...field("transportFrom")} maxLength={80} placeholder="an area or station" />
      </label>
      <label>
        Place to stay
        <select {...field("stayType")}>
          <option value="">Not decided</option>
          {STAY_TYPES.map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </label>
      <label>
        Area
        <input {...field("stayArea")} maxLength={80} placeholder="anywhere" />
      </label>
      <label>
        Most per night (€)
        <input {...field("nightlyBudget")} type="number" min={1} step="any" />
      </label>
      <button type="submit" aria-disabled={disabled}>
        Save details
      </button>
      {result && (
        <small className={result.ok ? undefined : "error"} role={result.ok ? "status" : "alert"}>
          {result.text}
        </small>
      )}
    </form>
  );
}
