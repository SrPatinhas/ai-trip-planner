import type { FormEvent } from "react";
import {
  type DetailChanges,
  MAX_TRAVELLERS,
  STAY_TYPES,
  type TripDetails,
} from "../domain/trip";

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
      needsTransport: text("needsTransport") && text("needsTransport") === "yes",
      transportFrom: text("transportFrom"),
      stayType: text("stayType"),
      stayArea: text("stayArea"),
      nightlyBudget: number("nightlyBudget"),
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
      <label>
        Airport transport
        <select
          name="needsTransport"
          defaultValue={details.needsTransport === null ? "" : details.needsTransport ? "yes" : "no"}
        >
          <option value="">Not decided</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      </label>
      <label>
        Leaving for the airport from
        <input
          name="transportFrom"
          defaultValue={details.transportFrom ?? ""}
          maxLength={80}
          placeholder="an area or station"
        />
      </label>
      <label>
        Place to stay
        <select name="stayType" defaultValue={details.stayType ?? ""}>
          <option value="">Not decided</option>
          {STAY_TYPES.map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
      </label>
      <label>
        Area
        <input
          name="stayArea"
          defaultValue={details.stayArea ?? ""}
          maxLength={80}
          placeholder="anywhere"
        />
      </label>
      <label>
        Most per night (€)
        <input
          name="nightlyBudget"
          type="number"
          min={1}
          step="any"
          defaultValue={details.nightlyBudget ?? ""}
        />
      </label>
      <button type="submit" disabled={disabled}>
        Save details
      </button>
    </form>
  );
}
