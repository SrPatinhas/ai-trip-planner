import { MapPinPlus } from "lucide-react";
import { type Dispatch, type FormEvent, type RefObject, type SetStateAction, useRef, useState } from "react";
import { stopsNote } from "../agent/replies";
import { stayDates, stayOf, type TripState } from "../agent/state";
import { formatDateRange, plural } from "../domain/format";
import { FIRST_STAY, MAX_STOP_NIGHTS, MAX_STOPS, stayKey, type Stop, type StopRequest, tooManyNights } from "../domain/stops";
import { sharedCountry } from "../domain/stays";
import { ANYWHERE, nights } from "../domain/trip";
import { heldItems, itemKey, type ItemStatus } from "../domain/booking";
import { ActionButton } from "./action-button";
import { LockNote } from "./booking-lock";
import { Flag } from "./flag";
import { Field, FIELDS, Hint, Section } from "./section";
import { Input } from "./ui/input";

/** Resolves to why nothing was changed, or to null. */
export type OnStop = (request: StopRequest) => Promise<string | null>;

/** The places of a trip with more than one, to read. */
export function StopsList({ trip }: { trip: TripState }) {
  const { details, stops } = trip;
  if (!details.destination || stops.length === 0) return null;
  const crowded = tooManyNights(details, stops);
  return (
    <Section title="Places to stay at">
      <ol className="grid w-full gap-3">
        <li>
          <strong className="block">1. {details.destination}</strong>
          <Hint>{crowded ? "No nights left" : <Nights trip={trip} stay={FIRST_STAY} />}</Hint>
        </li>
        {stops.map((stop, index) => (
          <li key={stop.id}>
            <strong className="block">{index + 2}. {stop.destination}</strong>
            <Hint>
              {details.returnOn ? <Nights trip={trip} stay={stayKey(stop)} /> : plural(stop.nights, "night")}
              {stop.area !== ANYWHERE && `, ${stop.area}`}
            </Hint>
          </li>
        ))}
      </ol>
      {crowded && <p className="text-destructive">{crowded}</p>}
      <Hint>{stopsNote(details.destination)}</Hint>
    </Section>
  );
}

type StopEdit = { nights: string; area: string };
export type StopDrafts = { place?: string; count?: string; edits?: Record<string, StopEdit | null> };

/** Every place that the trip stays at, in order, as fields. The first one keeps the nights that the others leave. */
export function Stops({ trip, onStop, drafts }: {
  trip: TripState;
  onStop: OnStop;
  drafts?: [StopDrafts, Dispatch<SetStateAction<StopDrafts>>];
}) {
  const section = useRef<HTMLDivElement>(null);
  const local = useState<StopDrafts>({});
  const [{ place = "", count = "", edits }, setDrafts] = drafts ?? local;
  const { details, stops, busy } = trip;
  if (!details.destination) return null;
  const crowded = tooManyNights(details, stops);

  async function add() {
    const problem = await onStop({ action: "set", destination: place, nights: count ? Number(count) : null });
    if (!problem) {
      setDrafts((current) => current.place === place && current.count === count ? { ...current, place: "", count: "" } : current);
    }
    return problem;
  }

  return (
    <Section title="Places to stay at" ref={section} tabIndex={-1}>
      {stops.length > 0 && (
        <ol className="grid w-full gap-3">
          <li className="grid gap-0.5 rounded-lg border bg-secondary p-3">
            <strong>1. {details.destination}</strong>
            <Hint>{crowded ? "No nights left" : <Nights trip={trip} stay={FIRST_STAY} />}</Hint>
          </li>
          {stops.map((stop, index) => (
            <StopItem
              key={stop.id} number={index + 2} stop={stop} trip={trip} next={section} onStop={onStop}
              edit={edits?.[stop.id] ?? null}
              setEdit={(update) => setDrafts((draft) => {
                const before = draft.edits?.[stop.id] ?? null;
                const after = typeof update === "function" ? update(before) : update;
                return after === before ? draft : { ...draft, edits: { ...draft.edits, [stop.id]: after } };
              })}
            />
          ))}
        </ol>
      )}
      {crowded && <p className="text-destructive">{crowded}</p>}
      <Hint>
        {stops.length > 0 ? stopsNote(details.destination) : `Staying in more than one city? ${stopsNote(details.destination)}`}
      </Hint>
      {stops.length >= MAX_STOPS ? (
        <Hint>A trip can have {MAX_STOPS} places after the first one. Remove one to add another.</Hint>
      ) : (
        <form className="grid w-full gap-3" onSubmit={(event: FormEvent) => event.preventDefault()}>
          <div className={FIELDS}>
            <Field label="Then stay in">
              <Input value={place} maxLength={80} onChange={({ target }) => { const place = target.value; setDrafts((draft) => ({ ...draft, place })); }} />
            </Field>
            <Field label="Nights there">
              <Input type="number" min={1} max={MAX_STOP_NIGHTS} value={count} onChange={({ target }) => { const count = target.value; setDrafts((draft) => ({ ...draft, count })); }} />
            </Field>
          </div>
          <div>
            <ActionButton quiet blocked={busy || !place.trim() || !count} next={section} onAction={add}>
              <MapPinPlus aria-hidden />
              Add this place
            </ActionButton>
          </div>
        </form>
      )}
    </Section>
  );
}

function Nights({ trip, stay }: { trip: TripState; stay: string }) {
  const dates = stayDates(trip, stay);
  return dates ? `${formatDateRange(dates.checkIn, dates.checkOut)}, ${plural(nights(dates), "night")}` : "No dates yet";
}

/** Why a stay can't change. Only the provider's confirmation makes it booked. */
const HELD: Partial<Record<ItemStatus, string>> & { booked: string } = {
  booking: "This stay is being booked, so its place, area and nights stay as they are for now.",
  unknown: "This stay may be booked, so its place, area and nights stay as they are. Settle it under Booking first.",
  booked: "This stay is booked, so its place, area and nights stay as they are. You can cancel it under Booking.",
};

interface StopItemProps {
  number: number;
  stop: Stop;
  trip: TripState;
  /** Gets the focus once this place is gone. */
  next: RefObject<HTMLElement | null>;
  onStop: OnStop;
  edit: StopEdit | null;
  setEdit: Dispatch<SetStateAction<StopEdit | null>>;
}

function StopItem({ number, stop, trip, next, onStop, edit, setEdit }: StopItemProps) {
  const self = useRef<HTMLLIElement>(null);
  const held = heldItems(trip.booking).find((item) => itemKey(item) === stayKey(stop));
  const { destination, area } = stop;
  const key = stayKey(stop);
  const typed = edit ?? { nights: String(stop.nights), area };
  const country = sharedCountry(stayOf(trip, key).options);

  async function save() {
    const problem = await onStop({ action: "set", destination, nights: Number(typed.nights), area: typed.area.trim() || ANYWHERE });
    if (!problem) setEdit((current) => current?.nights === typed.nights && current.area === typed.area ? null : current);
    return problem;
  }

  return (
    <li ref={self} tabIndex={-1} aria-label={destination} className="grid gap-2 rounded-lg border bg-secondary p-3">
      <strong className="flex items-center gap-2">
        {number}. {destination}
        <Flag country={country} />
      </strong>
      <Hint>
        {trip.details.returnOn ? <Nights trip={trip} stay={key} /> : plural(stop.nights, "night")}
        {area !== ANYWHERE && `, ${area}`}
      </Hint>
      {edit && !held && (
        <div className={FIELDS}>
          <Field label="Nights">
            <Input
              type="number"
              min={1}
              max={MAX_STOP_NIGHTS}
              value={typed.nights}
              onChange={({ target }) => setEdit({ ...typed, nights: target.value })}
            />
          </Field>
          <Field label="Area">
            <Input value={typed.area} maxLength={80} onChange={({ target }) => setEdit({ ...typed, area: target.value })} />
          </Field>
        </div>
      )}
      {held && <LockNote>{HELD[held.status] ?? HELD.booked}</LockNote>}
      {!held && (<div className="flex flex-wrap gap-2">
        {edit ? (
          <ActionButton blocked={trip.busy || !typed.nights || (Number(typed.nights) === stop.nights && (typed.area.trim() || ANYWHERE) === area)} next={self} label={`Save ${destination}`} onAction={save}>
            Save
          </ActionButton>
        ) : (
          <ActionButton
            quiet
            next={self}
            label={`Change ${destination}`}
            onAction={async () => {
              setEdit(typed);
              return null;
            }}
          >
            Change
          </ActionButton>
        )}
        {edit && (
          <ActionButton
            quiet
            next={self}
            label={`Leave ${destination} as it is`}
            onAction={async () => {
              setEdit(null);
              return null;
            }}
          >
            Close
          </ActionButton>
        )}
        <ActionButton quiet blocked={trip.busy} next={next} label={`Remove ${destination}`} onAction={() => onStop({ action: "remove", destination })}>
          Remove
        </ActionButton>
      </div>)}
    </li>
  );
}
