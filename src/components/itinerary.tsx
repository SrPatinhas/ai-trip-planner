import { BedDouble, DoorOpen, type LucideIcon, Plane, Ticket } from "lucide-react";
import type { Itinerary, Step } from "../agent/itinerary";
import { stopsNote } from "../agent/replies";
import type { TripState } from "../agent/state";
import { formatDate, formatDateRange, formatDuration, formatTime, plural } from "../domain/format";
import { Hint, Section } from "./section";

const ICONS: Record<Step["kind"], LucideIcon> = { flight: Plane, "check-in": BedDouble, "check-out": DoorOpen, experience: Ticket };

/** What a step says: its name, and the facts below it. */
function said(step: Step): { title: string; facts: (string | null | false)[] } {
  if (step.kind === "flight") {
    const { leg, flight } = step;
    const [left, landed] = [leg.departAt, leg.arriveAt].map((time) => time.slice(0, 10));
    return {
      title: `${formatTime(leg.departAt)} Flight from ${leg.from} to ${leg.to}`,
      facts: [
        `${flight.airline}, ${leg.stops ? plural(leg.stops, "stop") : "direct"}${leg.durationMinutes ? `, ${formatDuration(leg.durationMinutes)}` : ""}`,
        `Lands at ${formatTime(leg.arriveAt)}${landed === left ? "" : ` on ${formatDate(landed!)}`}, local time`,
      ],
    };
  }
  if (step.kind === "experience") {
    return { title: step.experience.title, facts: ["Not booked by this app. Choose the time on Viator."] };
  }
  const { stay, place, kind } = step;
  return kind === "check-in"
    ? { title: `Check in at ${stay.name}`, facts: [stay.address ?? place, stay.room] }
    : { title: `Check out of ${stay.name}`, facts: [place] };
}

/** The booked trip, day by day. The page and the printed summary show the same. */
export function ItineraryDays({ itinerary: { days, anyDay }, trip }: { itinerary: Itinerary; trip: TripState }) {
  return (
    <>
      <ol aria-label="Your trip, day by day" className="grid w-full gap-4 print:block print:space-y-4">
        {days.map(({ date, steps }) => (
          <li key={date} className="grid gap-2 break-inside-avoid">
            <h3 className="text-sm font-semibold text-primary-strong">{formatDate(date)}</h3>
            <ul className="grid gap-3 border-l-2 border-accent-line pl-4">
              {steps.map((step) => {
                const Icon = ICONS[step.kind];
                const { title, facts } = said(step);
                return (
                  <li key={step.id} className="grid gap-0.5 wrap-anywhere">
                    <strong className="flex items-start gap-2">
                      <Icon aria-hidden className="mt-1 size-4 shrink-0 text-primary-strong" />
                      {title}
                    </strong>
                    {facts.filter(Boolean).map((fact, index) => (
                      <Hint key={index}>{fact}</Hint>
                    ))}
                    {"reference" in step && step.kind !== "check-out" && step.reference && (
                      <span className="text-sm">
                        Confirmation code: <strong className="tabular-nums">{step.reference}</strong>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
      {anyDay.length > 0 && (
        <div className="grid gap-1">
          <h3 className="text-sm font-semibold text-primary-strong">On a day that you choose</h3>
          <ul className="grid gap-1">
            {anyDay.map(({ id, title, visit }) => (
              <li key={id} className="wrap-anywhere">
                {title} <Hint>in {visit.place}, {formatDateRange(visit.from, visit.to)}. Not booked by this app.</Hint>
              </li>
            ))}
          </ul>
        </div>
      )}
      {trip.stops.length > 0 && <Hint>{stopsNote(trip.details.destination!)}</Hint>}
    </>
  );
}

export const ITINERARY = "itinerary";

export const ItineraryCard = (props: { itinerary: Itinerary; trip: TripState }) => (
  <Section title="Itinerary" id={ITINERARY} tabIndex={-1}>
    <ItineraryDays {...props} />
  </Section>
);
