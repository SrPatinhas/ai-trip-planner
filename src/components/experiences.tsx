import { Ticket } from "lucide-react";
import { type ReactNode, type RefObject, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { foundExperiences, isOnTrip, isTripBooked, visitsOf } from "../agent/experiences";
import type { TripState } from "../agent/state";
import {
  CATEGORIES,
  type Category,
  estimate,
  type Experience,
  type ExperienceFilter,
  filterExperiences,
  type Length,
  LENGTHS,
  type Visit,
} from "../domain/experiences";
import { formatDate, formatDateRange, plural } from "../domain/format";
import { ActionButton } from "./action-button";
import { Empty } from "./empty-tab";
import { Picture } from "./picture";
import { Field, FIELDS, Hint, Searching, Section, SourceNote } from "./section";
import { NativeSelect, NativeSelectOption } from "./ui/native-select";
import { useMoney } from "../lib/use-money";

export interface ExperienceActions {
  /** `day` is null for any day at that place. Each resolves to why nothing was done, or to null. */
  onFind: (stay: string, day: string | null) => Promise<string | null>;
  onAdd: (id: string, searchId: string | null) => Promise<string | null>;
  onRemove: (id: string) => Promise<string | null>;
}

const NO_FILTER: ExperienceFilter = { category: null, length: null, maxPrice: null };
const MAX_PRICES = [25, 50, 100];

const daysOf = ({ from, to }: Visit): string[] => {
  const days: string[] = [];
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000) days.push(new Date(at).toISOString().slice(0, 10));
  return days;
};

const when = ({ from, to }: Visit): string => (from === to ? formatDate(from) : formatDateRange(from, to));

const hours = (minutes: number): string => (minutes < 60 ? `${minutes} min` : `${Math.round((minutes / 60) * 10) / 10} h`);
const lengthSaid = ({ minutes }: Experience): string =>
  !minutes ? "Duration not stated" : minutes.from === minutes.to ? hours(minutes.from) : `${hours(minutes.from)} to ${hours(minutes.to)}`;

/** Things to do once the trip is booked, and what the user added. */
export function Experiences({ trip, onFind, onAdd, onRemove }: { trip: TripState } & ExperienceActions) {
  const panel = useRef<HTMLElement>(null);
  const visits = isTripBooked(trip) ? visitsOf(trip) : [];
  const hasAdded = trip.added.length > 0;
  return (
    <section ref={panel} aria-label="Experiences" tabIndex={-1} className="grid gap-4">
      {visits.length > 0 || hasAdded ? (
        <Hint>
          {trip.demo
            ? "Outside demo mode, these come from Viator and are booked there."
            : "This app doesn't book these. Booking on Viator is real and costs money, unlike the test bookings here. The links say where you came from, so whoever runs this app may earn a commission."}
        </Hint>
      ) : (
        <Empty icon={<Ticket />}>Things to do appear here once your flight and every stay are booked.</Empty>
      )}
      {visits.length > 0 && <Finder trip={trip} visits={visits} onFind={onFind} onAdd={onAdd} />}
      {hasAdded && <Added trip={trip} onRemove={onRemove} next={panel} />}
    </section>
  );
}

function Finder({ trip, visits, onFind, onAdd }: { trip: TripState; visits: ReturnType<typeof visitsOf> } & Pick<ExperienceActions, "onFind" | "onAdd">) {
  const [stay, setStay] = useState(visits[0]?.key);
  const [day, setDay] = useState("");
  const [filter, setFilter] = useState(NO_FILTER);
  const results = useRef<HTMLDivElement>(null);
  const visit = visits.find(({ key }) => key === stay) ?? visits[0];
  if (!visit) return null;
  const days = daysOf(visit);
  const chosenDay = days.includes(day) ? day : "";
  const found = foundExperiences(trip);

  return (
    <Section title="Things to do" note={<SourceNote>{trip.demo ? "Invented experiences" : "From Viator, booked there"}</SourceNote>}>
      <div role="group" aria-label="Where and when" className={FIELDS}>
        {visits.length > 1 && (
          <Field label="Place">
            <NativeSelect value={visit.key} onChange={({ target }) => setStay(target.value)}>
              {visits.map(({ key, place }) => (
                <NativeSelectOption key={key} value={key}>{place}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field label="Day">
          <NativeSelect value={chosenDay} onChange={({ target }) => setDay(target.value)}>
            <NativeSelectOption value="">Any day there</NativeSelectOption>
            {days.map((one) => (
              <NativeSelectOption key={one} value={one}>{formatDate(one)}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <ActionButton blocked={trip.busy} quiet={found !== null} onAction={() => onFind(visit.key, chosenDay || null)}>
        Find things to do in {visit.place}
      </ActionButton>
      <div ref={results} role="group" aria-label="What was found" tabIndex={-1} className="grid w-full gap-3 empty:hidden">
        {found?.status === "searching" && <Searching />}
        {found?.status === "failed" && <p className="text-destructive">{found.problem}</p>}
        {found?.status === "ready" && (
          <>
            <p>
              <strong>{found.visit.place}</strong>, {when(found.visit)}
            </p>
            <Filters experiences={found.options} filter={filter} onFilter={setFilter} />
            <Results trip={trip} experiences={filterExperiences(found.options, filter)} found={found.options} searchId={found.searchId} onAdd={onAdd} next={results} />
          </>
        )}
      </div>
    </Section>
  );
}

function Filters({ experiences, filter, onFilter }: { experiences: Experience[]; filter: ExperienceFilter; onFilter: (filter: ExperienceFilter) => void }) {
  const { euros } = useMoney();
  // A kind that nothing has would only leave an empty list.
  const categories = CATEGORIES.filter((category) => category === filter.category || experiences.some((one) => one.categories.includes(category)));
  return (
    <div role="group" aria-label="Filter the experiences" className={FIELDS}>
      {categories.length > 0 && (
        <Field label="Kind">
          <NativeSelect value={filter.category ?? ""} onChange={({ target }) => onFilter({ ...filter, category: (target.value || null) as Category | null })}>
            <NativeSelectOption value="">All kinds</NativeSelectOption>
            {categories.map((category) => (
              <NativeSelectOption key={category}>{category}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field label="Duration">
        <NativeSelect value={filter.length ?? ""} onChange={({ target }) => onFilter({ ...filter, length: (target.value || null) as Length | null })}>
          <NativeSelectOption value="">Any duration</NativeSelectOption>
          {Object.entries(LENGTHS).map(([length, { label }]) => (
            <NativeSelectOption key={length} value={length}>{label}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Price for one adult">
        <NativeSelect value={filter.maxPrice ?? ""} onChange={({ target }) => onFilter({ ...filter, maxPrice: target.value ? Number(target.value) : null })}>
          <NativeSelectOption value="">Any price</NativeSelectOption>
          {MAX_PRICES.map((price) => (
            <NativeSelectOption key={price} value={price}>Up to {euros(price)}</NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
    </div>
  );
}

interface ResultsProps {
  trip: TripState;
  experiences: Experience[];
  /** Everything that was found. A filter on this page does not change the numbers that the user can say. */
  found: Experience[];
  searchId: string | null;
  onAdd: ExperienceActions["onAdd"];
  next: RefObject<HTMLElement | null>;
}

function Results({ trip, experiences, found, searchId, onAdd, next }: ResultsProps) {
  if (experiences.length === 0) return <p>Nothing fits these filters. Change one to see the others.</p>;
  return (
    <ul aria-label="Experiences" className="grid gap-3">
      {experiences.map((experience) => (
        <Card key={experience.id} experience={experience} number={found.indexOf(experience) + 1} travellers={trip.details.travellers ?? 1}>
          {experience.description && <Hint className="line-clamp-3">{experience.description}</Hint>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {trip.added.some(({ id }) => id === experience.id) ? (
              <strong className="text-sm text-success">Added</strong>
            ) : (
              <ActionButton blocked={trip.busy} next={next} label={`Add ${experience.title}`} onAction={() => onAdd(experience.id, searchId)}>
                Add to trip
              </ActionButton>
            )}
            <ProviderLink experience={experience} demo={trip.demo}>{trip.demo ? "Example link" : "See it on Viator"}</ProviderLink>
          </div>
        </Card>
      ))}
    </ul>
  );
}

function Added({ trip, onRemove, next }: { trip: TripState; onRemove: ExperienceActions["onRemove"]; next: RefObject<HTMLElement | null> }) {
  return (
    <Section title="Added to your trip" note={<Hint>Not booked by this app</Hint>}>
      <ul aria-label="Added experiences" className="grid w-full gap-3">
        {trip.added.map((experience) => (
          <Card key={experience.id} experience={experience} travellers={trip.details.travellers ?? 1}>
            <Hint>
              {experience.visit.place}, {when(experience.visit)}
            </Hint>
            {!isOnTrip(trip, experience.visit) && (
              <p className="text-sm text-destructive">Your trip no longer goes there on those days, so this isn't in the total.</p>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <ProviderLink experience={experience} demo={trip.demo}>{trip.demo ? "Example link" : "Book on Viator"}</ProviderLink>
              <ActionButton quiet blocked={trip.busy} next={next} label={`Remove ${experience.title}`} onAction={() => onRemove(experience.id)}>
                Remove
              </ActionButton>
            </div>
          </Card>
        ))}
      </ul>
    </Section>
  );
}

function Card({ experience, number, travellers, children }: { experience: Experience; number?: number; travellers: number; children: ReactNode }) {
  const { money } = useMoney();
  const { title, photo, rating, reviews, freeCancellation, price } = experience;
  const reviewCount = plural(reviews, "review");
  const reviewSummary = reviews === 0 ? "No reviews yet" : rating === null ? `${reviewCount} (rating unavailable)` : `${rating}/5 from ${reviewCount}`;
  const box = "size-20 shrink-0 rounded-md bg-muted object-cover";
  return (
    <li aria-label={title} className="grid gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-start gap-3">
        <Picture src={photo} alt={`Photo of ${title}`} className={box} fallback={<Hint className={cn("grid place-items-center", box)}>No photo</Hint>} />
        <span className="grid min-w-0 flex-[1_1_9rem] gap-0.5">
          <strong>{number && `${number}. `}{title}</strong>
          <Hint>{[lengthSaid(experience), reviewSummary].join(" · ")}</Hint>
          {freeCancellation && <Hint>Free cancellation, see the terms there</Hint>}
        </span>
        <span className="ml-auto grid justify-items-end text-right tabular-nums">
          <strong className="text-base">from {money(price)}</strong>
          <Hint>for one adult</Hint>
          {travellers > 1 && <Hint>about {money(estimate(experience, travellers))} for {travellers}</Hint>}
        </span>
      </div>
      {children}
    </li>
  );
}

const ProviderLink = ({ experience, demo, children }: { experience: Experience; demo: boolean; children: string }) => (
  <a
    href={experience.url}
    target="_blank"
    rel={demo ? "noreferrer nofollow" : "noreferrer nofollow sponsored"}
    aria-label={`${children}: ${experience.title}, opens in a new tab`}
    className="inline-flex min-h-8 items-center"
  >
    {children}
  </a>
);
