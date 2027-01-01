import { type FormEvent, type ReactNode, useState } from "react";
import type { SavedDetails } from "../agent/trip-agent";
import type { BookingItem } from "../domain/booking";
import {
  type DetailChanges,
  type DetailField,
  MAX_TRAVELLERS,
  STAY_TYPES,
  type TripDetails,
} from "../domain/trip";
import { LockNote } from "./booking-lock";
import { Field, FIELDS, Hint, Section } from "./section";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

export type DetailEdits = Partial<Record<DetailField, string>>;

interface DetailsFormProps {
  details: TripDetails;
  disabled: boolean;
  /** What a booking was made with. These can be read, but not changed. */
  locked?: DetailField[];
  held: BookingItem[];
  /** Only what the user typed and has not saved. Every other field shows the trip as it is. Kept outside, so that it stays when the form closes. */
  edits: DetailEdits;
  onEdits: (change: (edits: DetailEdits) => DetailEdits) => void;
  /** Resolves to null when the changes could not be sent. */
  onSave: (changes: DetailChanges) => Promise<SavedDetails | null>;
  /** More buttons, next to the one that saves. */
  children?: ReactNode;
}

const NUMBERS: readonly DetailField[] = ["travellers", "budget", "nightlyBudget"];

/** Turns the text of a field into the value the planner expects. An empty field changes nothing. */
function read(name: DetailField, text: string): unknown {
  const value = text.trim();
  if (!value) return null;
  if (name === "needsTransport") return value === "true";
  return NUMBERS.includes(name) ? Number(value) : value;
}

export function DetailsForm({ details, disabled, locked = [], held, edits, onEdits, onSave, children }: DetailsFormProps) {
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const [refused, setRefused] = useState<DetailField[]>([]);

  const field = (name: DetailField) => ({
    name,
    "aria-invalid": refused.includes(name) || undefined,
    value: (locked.includes(name) ? undefined : edits[name]) ?? String(details[name] ?? ""),
    onChange: ({ target }: { target: { value: string } }) =>
      onEdits((current) => ({ ...current, [name]: target.value })),
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const sent = (Object.entries(edits) as [DetailField, string][]).filter(([name]) => !locked.includes(name));
    const changes: DetailChanges = {};
    for (const [name, text] of sent) changes[name] = read(name, text);
    setResult(undefined);
    const saved = await onSave(changes);
    if (!saved) return setResult({ ok: false, text: "I couldn't confirm that this was saved. Check the trip before you try again." });
    setRefused(saved.refused);
    setResult(saved.problems.length > 0 ? { ok: false, text: saved.problems.join(" ") } : { ok: true, text: "Saved." });

    // Show what the planner accepted, except where the user has typed again since. What it refused stays to be fixed.
    onEdits((current) => {
      const left = { ...current };
      for (const [name, text] of sent) {
        if (left[name] === text && !saved.refused.includes(name)) delete left[name];
      }
      return left;
    });
  }

  return (
    <Section title="Trip details">
      {locked.length > 0 && (
        <LockNote>
          {held.some(({ status }) => status === "unknown")
            ? "Some details are locked. Settle the unconfirmed result under Booking before changing them."
            : held.some(({ status }) => status === "booking")
              ? "Some details are locked while a booking is in progress."
              : "Some details are locked by a confirmed booking. Cancel the booking first to change them."}
        </LockNote>
      )}
      <form className={FIELDS} onSubmit={submit}>
        <Field label="From">
          <Input {...field("origin")} readOnly={locked.includes("origin")} maxLength={80} />
        </Field>
        <Field label="To">
          <Input {...field("destination")} readOnly={locked.includes("destination")} maxLength={80} />
        </Field>
        <Field label="Leave">
          <Input {...field("departOn")} readOnly={locked.includes("departOn")} type="date" />
        </Field>
        <Field label="Return">
          <Input {...field("returnOn")} readOnly={locked.includes("returnOn")} type="date" />
        </Field>
        <Field label="Travellers (18 or older)">
          <Input {...field("travellers")} readOnly={locked.includes("travellers")} type="number" min={1} max={MAX_TRAVELLERS} />
        </Field>
        <Field label="Total budget (€)">
          <Input {...field("budget")} type="number" min={1} step="any" />
        </Field>
        <Field label="Airport transport">
          <NativeSelect {...field("needsTransport")}>
            <NativeSelectOption value="">Not decided</NativeSelectOption>
            <NativeSelectOption value="true">Yes</NativeSelectOption>
            <NativeSelectOption value="false">No</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field label="Leaving for the airport from">
          <Input {...field("transportFrom")} maxLength={80} placeholder="an area or station" />
        </Field>
        <Field label="Place to stay">
          <NativeSelect {...field("stayType")} disabled={locked.includes("stayType")}>
            <NativeSelectOption value="">Not decided</NativeSelectOption>
            {STAY_TYPES.map((type) => (
              <NativeSelectOption key={type}>{type}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Area">
          <Input {...field("stayArea")} readOnly={locked.includes("stayArea")} maxLength={80} placeholder="anywhere" />
        </Field>
        <Field label="Most per night (€)">
          <Input {...field("nightlyBudget")} readOnly={locked.includes("nightlyBudget")} type="number" min={1} step="any" />
        </Field>
        <div className="col-span-full flex flex-wrap items-center gap-2">
          <Button type="submit" aria-disabled={disabled}>
            Save details
          </Button>
          {children}
        </div>
        {result && (
          <Hint className={result.ok ? undefined : "text-destructive"} role={result.ok ? "status" : "alert"}>
            {result.text}
          </Hint>
        )}
      </form>
    </Section>
  );
}
