import { type FormEvent, useState } from "react";
import { isAdult, type Party, PARTY_PROBLEMS, partySchema } from "../domain/travellers";
import { Field, FIELDS, Hint } from "./section";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";

interface TravellersFormProps {
  count: number;
  departOn: string | null;
  saved: Party | null;
  onSave: (party: Party) => void;
}

const FIELD_NAMES: Record<string, string> = {
  title: "title",
  givenName: "first name",
  familyName: "last name",
  gender: "gender",
  bornOn: "date of birth",
};

const GROUP = `${FIELDS} rounded-lg border p-3`;

/** Says which field to correct, without repeating what was typed. */
function problemAt([group, index, field]: PropertyKey[]): string {
  if (group === "email") return "Check the email address.";
  if (group === "phone") return "Check the phone number. It starts with + and the country code.";
  return `Check the ${FIELD_NAMES[String(field)] ?? "details"} of traveller ${Number(index) + 1}.`;
}

export function TravellersForm({ count, departOn, saved, onSave }: TravellersFormProps) {
  const complete = saved?.travellers.length === count;
  const [message, setMessage] = useState<string>();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const read = (name: string) => String(data.get(name) ?? "").trim();
    const parsed = partySchema.safeParse({
      travellers: Array.from({ length: count }, (_, index) => ({
        title: read(`title-${index}`),
        givenName: read(`givenName-${index}`),
        familyName: read(`familyName-${index}`),
        gender: read(`gender-${index}`),
        bornOn: read(`bornOn-${index}`),
      })),
      email: read("email"),
      phone: read("phone").replace(/[\s()-]/g, ""),
    });
    if (!parsed.success) return setMessage(problemAt(parsed.error.issues[0]!.path));
    if (departOn && parsed.data.travellers.some(({ bornOn }) => !isAdult(bornOn, departOn))) {
      return setMessage(`${PARTY_PROBLEMS.age} when the trip starts.`);
    }
    onSave(parsed.data);
    setMessage("Saved.");
  }

  return (
    <details className="w-full" open={!complete}>
      <summary className="cursor-pointer font-medium">Traveller details</summary>
      <form className="grid justify-items-start gap-4 pt-3" onSubmit={submit}>
        <p className="rounded-lg bg-warning-soft p-3 text-[0.8125rem]">
          Use invented details, because these are test bookings. They stay in this browser until you
          approve an item, and are never sent to the AI.
        </p>
        {Array.from({ length: count }, (_, index) => {
          const traveller = saved?.travellers[index];
          return (
            // The list only depends on the count, so the position identifies a traveller.
            <fieldset key={index} className={GROUP}>
              <legend className="px-1 font-medium">Traveller {index + 1} (18 or older)</legend>
              <Field label="Title">
                <NativeSelect name={`title-${index}`} defaultValue={traveller?.title}>
                  <NativeSelectOption value="ms">Ms</NativeSelectOption>
                  <NativeSelectOption value="mr">Mr</NativeSelectOption>
                  <NativeSelectOption value="mrs">Mrs</NativeSelectOption>
                  <NativeSelectOption value="miss">Miss</NativeSelectOption>
                  <NativeSelectOption value="dr">Dr</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field label="First name">
                <Input name={`givenName-${index}`} defaultValue={traveller?.givenName} maxLength={60} required />
              </Field>
              <Field label="Last name">
                <Input name={`familyName-${index}`} defaultValue={traveller?.familyName} maxLength={60} required />
              </Field>
              <Field label="Gender, as the airline asks for it">
                <NativeSelect name={`gender-${index}`} defaultValue={traveller?.gender}>
                  <NativeSelectOption value="f">Female</NativeSelectOption>
                  <NativeSelectOption value="m">Male</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field label="Date of birth">
                <Input name={`bornOn-${index}`} type="date" defaultValue={traveller?.bornOn} required />
              </Field>
            </fieldset>
          );
        })}
        <fieldset className={GROUP}>
          <legend className="px-1 font-medium">Contact for everyone</legend>
          <Field label="Email">
            <Input name="email" type="email" defaultValue={saved?.email} required />
          </Field>
          <Field label="Phone">
            <Input name="phone" type="tel" defaultValue={saved?.phone} placeholder="+351 210 000 000" required />
          </Field>
        </fieldset>
        <Button type="submit">Save travellers</Button>
        {message && <Hint role="status">{message}</Hint>}
      </form>
    </details>
  );
}
