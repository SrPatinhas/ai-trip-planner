import type { FormEvent } from "react";
import { type DetailChanges, MAX_TRAVELLERS, type TripDetails } from "../domain/trip";

interface DetailsFormProps {
  details: TripDetails;
  disabled: boolean;
  onSave: (changes: DetailChanges) => void;
}

export function DetailsForm({ details, disabled, onSave }: DetailsFormProps) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const text = (name: string) => String(data.get(name) ?? "").trim() || null;
    const number = (name: string) => (text(name) ? Number(text(name)) : null);
    onSave({
      origin: text("origin"),
      destination: text("destination"),
      departOn: text("departOn"),
      returnOn: text("returnOn"),
      travellers: number("travellers"),
      budget: number("budget"),
    });
  }

  return (
    <form className="card details" onSubmit={submit}>
      <h2>Trip details</h2>
      <label>
        From
        <input name="origin" defaultValue={details.origin ?? ""} maxLength={80} />
      </label>
      <label>
        To
        <input name="destination" defaultValue={details.destination ?? ""} maxLength={80} />
      </label>
      <label>
        Leave
        <input name="departOn" type="date" defaultValue={details.departOn ?? ""} />
      </label>
      <label>
        Return
        <input name="returnOn" type="date" defaultValue={details.returnOn ?? ""} />
      </label>
      <label>
        Travellers
        <input
          name="travellers"
          type="number"
          min={1}
          max={MAX_TRAVELLERS}
          defaultValue={details.travellers ?? ""}
        />
      </label>
      <label>
        Total budget (€)
        <input name="budget" type="number" min={1} step="any" defaultValue={details.budget ?? ""} />
      </label>
      <button type="submit" disabled={disabled}>
        Save details
      </button>
    </form>
  );
}
