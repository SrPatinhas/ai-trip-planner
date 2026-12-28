import { type FormEvent, useState } from "react";
import { isAdult, type Party, PARTY_PROBLEMS, partySchema } from "../domain/travellers";

interface TravellersFormProps {
  count: number;
  departOn: string | null;
  saved: Party | null;
  onSave: (party: Party) => void;
}

const FIELDS: Record<string, string> = {
  title: "title",
  givenName: "first name",
  familyName: "last name",
  gender: "gender",
  bornOn: "date of birth",
};

/** Says which field to correct, without repeating what was typed. */
function problemAt([group, index, field]: PropertyKey[]): string {
  if (group === "email") return "Check the email address.";
  if (group === "phone") return "Check the phone number. It starts with + and the country code.";
  return `Check the ${FIELDS[String(field)] ?? "details"} of traveller ${Number(index) + 1}.`;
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
    <details className="travellers" open={!complete}>
      <summary>Traveller details</summary>
      <form onSubmit={submit}>
        <p className="notice">
          Use invented details, because these are test bookings. They stay in this browser until you
          approve an item, and are never sent to the AI.
        </p>
        {Array.from({ length: count }, (_, index) => {
          const traveller = saved?.travellers[index];
          return (
            // The list only depends on the count, so the position identifies a traveller.
            <fieldset key={index} className="details">
              <legend>Traveller {index + 1} (18 or older)</legend>
              <label>
                Title
                <select name={`title-${index}`} defaultValue={traveller?.title}>
                  <option value="ms">Ms</option>
                  <option value="mr">Mr</option>
                  <option value="mrs">Mrs</option>
                  <option value="miss">Miss</option>
                  <option value="dr">Dr</option>
                </select>
              </label>
              <label>
                First name
                <input name={`givenName-${index}`} defaultValue={traveller?.givenName} maxLength={60} required />
              </label>
              <label>
                Last name
                <input name={`familyName-${index}`} defaultValue={traveller?.familyName} maxLength={60} required />
              </label>
              <label>
                Gender, as the airline asks for it
                <select name={`gender-${index}`} defaultValue={traveller?.gender}>
                  <option value="f">Female</option>
                  <option value="m">Male</option>
                </select>
              </label>
              <label>
                Date of birth
                <input name={`bornOn-${index}`} type="date" defaultValue={traveller?.bornOn} required />
              </label>
            </fieldset>
          );
        })}
        <fieldset className="details">
          <legend>Contact for everyone</legend>
          <label>
            Email
            <input name="email" type="email" defaultValue={saved?.email} required />
          </label>
          <label>
            Phone
            <input name="phone" type="tel" defaultValue={saved?.phone} placeholder="+351 210 000 000" required />
          </label>
        </fieldset>
        <button type="submit">Save travellers</button>
        {message && <small role="status">{message}</small>}
      </form>
    </details>
  );
}
